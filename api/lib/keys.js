"use strict";
// The owners' logbook keys (docs/DESIGN.md §5.6): CarTrace's server keeps each account's record, which it cannot open
// (the private key is encrypted under the owner's password and recovery code), and every earlier version: a change
// appends one, the public key never changes, nothing is ever deleted. One file per account in <dataDir>/keys/.
const fs = require("fs");
const path = require("path");

const B64 = /^[A-Za-z0-9_-]+$/;
const len = (s) => (typeof s === "string" && B64.test(s) ? Buffer.from(s, "base64url").length : -1);

/** null when the record has the shape of §5.6, else the problem. */
function checkRecord(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return "record";
  if (Object.keys(r).sort().join() !== "created,kind,password,publicKey,recovery,v") return "fields";
  if (r.v !== 1 || r.kind !== "cartrace-logbook-key") return "version";
  if (len(r.publicKey) !== 65 || Buffer.from(r.publicKey, "base64url")[0] !== 4) return "publicKey";
  if (typeof r.created !== "string" || isNaN(Date.parse(r.created))) return "created";
  const p = r.password;
  if (!p || Object.keys(p).sort().join() !== "ct,iter,iv,kdf,salt" || p.kdf !== "PBKDF2-SHA256" || !Number.isInteger(p.iter) || p.iter < 600000 || p.iter > 5000000) return "password";
  if (len(p.salt) !== 16 || len(p.iv) !== 12 || len(p.ct) < 100 || len(p.ct) > 300) return "password";
  const q = r.recovery;
  if (!q || Object.keys(q).sort().join() !== "ct,iv,lang" || !["it", "en"].includes(q.lang) || len(q.iv) !== 12 || len(q.ct) < 100 || len(q.ct) > 300) return "recovery";
  return null;
}

function createKeyStore(dataDir) {
  const dir = path.join(dataDir, "keys");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (account) => path.join(dir, account.toLowerCase() + ".json");
  const read = (account) => { try { return JSON.parse(fs.readFileSync(file(account), "utf8")); } catch { return null; } };
  return {
    /** { current, versions } or null. */
    get(account) {
      const h = read(account);
      return h && h.versions.length ? { current: h.versions[h.versions.length - 1].record, versions: h.versions.length } : null;
    },
    /** All the versions, oldest first (for a recovery with an old password). */
    history(account) { const h = read(account); return h ? h.versions.map((v) => v.record) : []; },
    /** Appends a version; refuses a different public key. → "created" | "updated" | "same". */
    put(account, record) {
      const h = read(account) || { account: account.toLowerCase(), versions: [] };
      const last = h.versions[h.versions.length - 1];
      if (last && last.record.publicKey !== record.publicKey) { const e = new Error("public_key_changed"); e.code = "public_key_changed"; throw e; }
      if (last && JSON.stringify(last.record) === JSON.stringify(record)) return "same";
      if (h.versions.length >= 50) { const e = new Error("too_many_versions"); e.code = "too_many_versions"; throw e; }
      h.versions.push({ at: new Date().toISOString(), record });
      const tmp = file(account) + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(h), { mode: 0o600 });
      fs.renameSync(tmp, file(account));
      return last ? "updated" : "created";
    },
  };
}

module.exports = { checkRecord, createKeyStore };
