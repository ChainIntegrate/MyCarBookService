"use strict";
// People who use a car without owning it (docs/DESIGN.md §5.7). For each car: who its owner lets in and what they see,
// and the entries they send, encrypted, waiting for the owner to seal or refuse them. The server opens none of it.
//
// One file per car, <dataDir>/people/<tokenId>.json, all kept in memory too; the waiting photos beside it in
// <tokenId>/<photo id>. A car's state belongs to the owner who made it: the caller reads the holder from the registry
// at every request and passes it here; under another holder everything is erased (a sale or a move ends every permission).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { checkPayload } = require("./payload");

const LIMITS = { people: 4, pending: 50, done: 300, photos: 3, card: 4 * 1024, entry: 16 * 1024, photo: 3 * 1024 * 1024, photosPerCar: 60 * 1024 * 1024, orphanMs: 24 * 3600 * 1000 };
const SCOPES = ["story", "own"];
const TOKEN = /^0x[0-9a-f]{64}$/;
const ID = /^[0-9a-f]{32}$/;

const fail = (code) => { const e = new Error(code); e.people = code; return e; };
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** The bytes of an encrypted file in base64, or an error. */
function encrypted(purpose, data, max) {
  if (typeof data !== "string" || data.length > Math.ceil(max / 3) * 4 + 4) throw fail("bad_payload");
  const bytes = Buffer.from(data, "base64");
  if (bytes.toString("base64") !== data || !checkPayload(purpose, bytes).ok) throw fail("bad_payload");
  return bytes;
}

function createPeople(dataDir, limits = {}) {
  const L = { ...LIMITS, ...limits };
  const dir = path.join(dataDir, "people");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const cars = new Map(); // tokenId → { tokenId, owner, people, entries, photos }
  for (const f of fs.readdirSync(dir)) {
    if (!/^0x[0-9a-f]{64}\.json$/.test(f)) continue;
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); // unreadable: better not to start than to lose it
    cars.set(s.tokenId, s);
  }
  const photoDir = (tokenId) => path.join(dir, tokenId);
  const photoFile = (tokenId, id) => path.join(photoDir(tokenId), id);

  function save(s) {
    const file = path.join(dir, s.tokenId + ".json");
    if (!s.people.length && !s.entries.length && !s.photos.length) {
      cars.delete(s.tokenId);
      fs.rmSync(file, { force: true });
      fs.rmSync(photoDir(s.tokenId), { recursive: true, force: true });
      return;
    }
    cars.set(s.tokenId, s);
    fs.writeFileSync(file + ".tmp", JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
  }
  function dropPhotos(s, ids) {
    for (const id of ids) fs.rmSync(photoFile(s.tokenId, id), { force: true });
    s.photos = s.photos.filter((p) => !ids.includes(p.id));
  }
  /** The car's state under its holder of now; what an earlier holder left is erased. */
  function state(tokenId, holder) {
    const s = cars.get(tokenId);
    if (s && !same(s.owner, holder)) {
      s.people = []; s.entries = []; s.photos = [];
      save(s);
    } else if (s) return s;
    return { tokenId, owner: holder, people: [], entries: [], photos: [] };
  }
  const person = (s, account) => s.people.find((p) => same(p.account, account));
  const owned = (tokenId, holder, account) => { if (!same(holder, account)) throw fail("not_the_owner"); return state(tokenId, holder); };
  const active = (tokenId, holder, account) => {
    const s = state(tokenId, holder), p = person(s, account);
    if (!p || p.status !== "active") throw fail("not_allowed_here");
    return s;
  };

  return {
    /** The cars that name this account (as a person or as their owner), before checking who holds them now. */
    involving: (account) => [...cars.values()].filter((s) => same(s.owner, account) || person(s, account)).map((s) => s.tokenId),

    /** For the owner: the people and the entries waiting. */
    list(tokenId, holder, account) {
      const s = owned(tokenId, holder, account);
      return { people: s.people, entries: s.entries.filter((e) => e.status === "pending") };
    },
    waiting: (tokenId, holder) => state(tokenId, holder).entries.filter((e) => e.status === "pending").length,

    accepted: (tokenId, holder) => state(tokenId, holder).people.filter((p) => p.status === "active").length,

    /** Invites an account, or changes what it sees or its card. → "invited" | "updated" */
    set(tokenId, holder, account, { person: who, scope, card }) {
      const s = owned(tokenId, holder, account);
      if (!SCOPES.includes(scope)) throw fail("bad_request");
      if (same(who, holder)) throw fail("bad_request");
      encrypted("data", card, L.card);
      const p = person(s, who);
      if (!p && s.people.length >= L.people) throw fail("too_many_people");
      if (p) Object.assign(p, { scope, card });
      else s.people.push({ account: who, scope, status: "invited", card, at: new Date().toISOString() });
      save(s);
      return p ? "updated" : "invited";
    },

    /** Takes an account out: by the owner, or by the person. What waits stays for the owner to decide. */
    remove(tokenId, holder, account, who) {
      if (!same(holder, account) && !same(who, account)) throw fail("not_the_owner");
      const s = state(tokenId, holder);
      if (!person(s, who)) throw fail("not_found");
      s.people = s.people.filter((p) => !same(p.account, who));
      s.entries = s.entries.filter((e) => !same(e.author, who) || e.status === "pending");
      const used = new Set(s.entries.flatMap((e) => e.photos));
      dropPhotos(s, s.photos.filter((p) => same(p.author, who) && !used.has(p.id)).map((p) => p.id));
      save(s);
    },

    accept(tokenId, holder, account) {
      const s = state(tokenId, holder), p = person(s, account);
      if (!p) throw fail("not_found");
      p.status = "active";
      save(s);
    },

    /** What the person sees of the car on the server: their permission, their card, their own entries. Null if none. */
    mine(tokenId, holder, account) {
      const s = state(tokenId, holder), p = person(s, account);
      if (!p) return null;
      return { tokenId, owner: holder, scope: p.scope, status: p.status, card: p.card, entries: s.entries.filter((e) => same(e.author, account)) };
    },

    /** Checks a photo before its bytes count towards the day's limit. */
    checkPhoto(tokenId, holder, account, data) {
      const s = active(tokenId, holder, account);
      const bytes = encrypted("file", data, L.photo);
      const old = Date.now() - L.orphanMs;
      const used = new Set(s.entries.flatMap((e) => e.photos));
      const orphans = s.photos.filter((p) => !used.has(p.id) && Date.parse(p.at) < old).map((p) => p.id);
      if (orphans.length) { dropPhotos(s, orphans); save(s); }
      if (s.photos.reduce((n, p) => n + p.size, bytes.length) > L.photosPerCar) throw fail("too_many_waiting");
      return bytes;
    },
    addPhoto(tokenId, holder, account, bytes) {
      const s = active(tokenId, holder, account);
      const id = crypto.randomBytes(16).toString("hex");
      fs.mkdirSync(photoDir(tokenId), { recursive: true, mode: 0o700 });
      fs.writeFileSync(photoFile(tokenId, id), bytes, { mode: 0o600 });
      s.photos.push({ id, author: account, size: bytes.length, at: new Date().toISOString() });
      save(s);
      return id;
    },
    /** A waiting photo: for the owner and for its author. */
    photo(tokenId, holder, account, id) {
      const s = state(tokenId, holder);
      const p = ID.test(String(id)) ? s.photos.find((x) => x.id === id) : null;
      if (!p || !(same(account, holder) || (same(account, p.author) && person(s, account)))) throw fail("not_found");
      return fs.readFileSync(photoFile(tokenId, id));
    },

    /** Checks an entry before it counts towards the day's limit. */
    checkEntry(tokenId, holder, account, { file, photos }) {
      const s = active(tokenId, holder, account);
      encrypted("data", file, L.entry);
      const used = new Set(s.entries.flatMap((e) => e.photos));
      if (!Array.isArray(photos) || photos.length > L.photos || new Set(photos).size !== photos.length) throw fail("bad_request");
      if (!photos.every((id) => !used.has(id) && s.photos.some((p) => p.id === id && same(p.author, account)))) throw fail("bad_request");
      if (s.entries.filter((e) => e.status === "pending").length >= L.pending) throw fail("too_many_waiting");
    },
    addEntry(tokenId, holder, account, { file, photos }) {
      const s = active(tokenId, holder, account);
      const e = { id: crypto.randomBytes(16).toString("hex"), author: account, at: new Date().toISOString(), status: "pending", file, photos };
      s.entries.push(e);
      save(s);
      return e.id;
    },
    /** The author takes back an entry that waits, or clears a refused one from the list. */
    withdraw(tokenId, holder, account, id) {
      const s = active(tokenId, holder, account);
      const e = s.entries.find((x) => x.id === id && same(x.author, account) && x.status !== "sealed");
      if (!e) throw fail("not_found");
      dropPhotos(s, e.photos);
      s.entries = s.entries.filter((x) => x !== e);
      save(s);
    },
    /** The owner sealed or refused an entry: its photos leave the server, its text stays for its author. */
    done(tokenId, holder, account, id, result) {
      const s = owned(tokenId, holder, account);
      if (!["sealed", "refused"].includes(result)) throw fail("bad_request");
      const e = s.entries.find((x) => x.id === id && x.status === "pending");
      if (!e) throw fail("not_found");
      dropPhotos(s, e.photos);
      Object.assign(e, { status: result, photos: [], doneAt: new Date().toISOString() });
      if (!person(s, e.author)) s.entries = s.entries.filter((x) => x !== e);
      const done = s.entries.filter((x) => x.status !== "pending");
      if (done.length > L.done) { const oldest = new Set(done.slice(0, done.length - L.done)); s.entries = s.entries.filter((x) => !oldest.has(x)); }
      save(s);
    },
  };
}

module.exports = { createPeople, TOKEN, LIMITS };
