"use strict";
// CarTrace's owners' space (/app/): sign-in with the ChainIntegrate Account, the logbook key (password and recovery
// code, docs/DESIGN.md §5.6), my cars, adding a car, a car's story with its sealed mileage, a new entry. Phone first;
// the same page runs on a computer with the extension and in the ChainIntegrate Account app.
//
// - Only the ChainIntegrate Account (EIP-6963 "it.chainintegrate.account") is used: CarTrace serves those accounts.
// - Readings: CarTrace's /api/rpc (ChainIntegrate's node). Operations: the account (eth_sendTransaction), which shows
//   its own confirmation and has them sent. Files: /api/files (only encrypted), read back from ChainIntegrate's gateway.
// - The logbook key is opened in this page only, kept in memory, never stored nor sent.

const { JsonRpcProvider, FetchRequest, Contract, Interface, getAddress, toUtf8String, toUtf8Bytes, keccak256, id } = require("ethers");
const C = require("../lib/crypto");
const WORDS = require("./strings");
const CONFIG = require("./config.json");

const ACCOUNT_RDNS = "it.chainintegrate.account";
const GATEWAY = (CONFIG.ipfsGateway || "https://ipfs.chainintegrate.it").replace(/\/$/, "") + "/ipfs/";
const RECORD_KEY = id("MCBVehicleRecord");
const VEHICLES_ABI = [
  "function tokenIdsOf(address) view returns (bytes32[])",
  "function getDataForTokenId(bytes32, bytes32) view returns (bytes)",
  "function vehicleOf(bytes32) view returns (tuple(bytes32 vehicleId, address issuer, uint8 issuerRole, uint64 mintedAt))",
  "function statusOf(bytes32) view returns (uint8)",
  "function mint(bytes32 vehicleId, bytes32 contentHash, bytes recordRef)",
  "function updateRecord(bytes32 tokenId, bytes32 contentHash, bytes recordRef)",
  "function logEntry(bytes32 tokenId, bytes32 kmCommitment, bytes32 contentHash, bytes entryRef)",
  "event VehicleMinted(bytes32 indexed tokenId, bytes32 indexed vehicleId, address indexed issuer, uint8 issuerRole, bool conflict, bytes32 contentHash, bytes recordRef)",
  "event VehicleRecordUpdated(bytes32 indexed tokenId, bytes32 indexed vehicleId, bytes32 contentHash, bytes recordRef)",
  "event EntryLogged(bytes32 indexed tokenId, bytes32 indexed vehicleId, address indexed holder, bytes32 kmCommitment, bytes32 contentHash, bytes entryRef)",
];
const IV = new Interface(VEHICLES_ABI);

// ------------------------------------------------------------------ state

const st = {
  lang: (() => {
    let saved = null;
    try { saved = localStorage.getItem("cartrace.lang"); } catch { /* private mode */ }
    return saved === "it" || saved === "en" ? saved : (navigator.language || "it").slice(0, 2) === "en" ? "en" : "it";
  })(),
  provider: null, // the account's (EIP-1193)
  account: null,
  me: null, // /api/me
  keyRecord: null,
  privateKey: null, // CryptoKey, in memory only
  view: "start", // start | keyNew | keyWords | unlock | recover | cars | add | car | entry
  words: null, // the recovery code, shown once
  check: null, // the words asked back
  cars: [],
  car: null,
  msg: null,
  busy: null,
  drafts: {}, // what the client typed in each view's form, kept across messages and redraws
  shown: null, // the view on screen
};
const t = () => WORDS[st.lang] || WORDS.it;
const reader = (() => {
  const url = new URL(CONFIG.rpc || "/api/rpc", location.origin).href;
  const req = new FetchRequest(url);
  req.setHeader("x-cartrace", "1");
  return new JsonRpcProvider(req, Number(CONFIG.chainId), { staticNetwork: true, batchMaxCount: 1 });
})();
const vehicles = () => new Contract(CONFIG.vehicleRegistry, VEHICLES_ABI, reader);

// ------------------------------------------------------------------ helpers

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const btn = (label, onclick, cls = "") => h("button", { type: "button", class: cls, onclick, disabled: st.busy ? true : null }, label);
const field = (label, attrs, hint) => h("label", {}, label, h("input", attrs), hint ? h("span", { class: "hint" }, hint) : null);
const say = (text, cls = "err") => { st.msg = { text, cls }; st.busy = null; render(); };
const busy = (text) => { st.busy = text; render(); };
const fmtDate = (d) => new Date(d).toLocaleDateString(st.lang === "it" ? "it-IT" : "en-GB", { day: "numeric", month: "short", year: "numeric" });

async function api(path, body) {
  const init = body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-cartrace": "1" }, body: JSON.stringify(body) };
  const res = await fetch(path, init);
  let out = {};
  try { out = await res.json(); } catch { /* no body */ }
  if (!res.ok) { const e = new Error(out.error || String(res.status)); e.status = res.status; e.body = out; throw e; }
  return out;
}

function errorText(e) {
  const tx = t();
  if (!e) return tx.failed("?");
  if (e.code === 4001 || e.code === "ACTION_REJECTED") return tx.cancelled;
  const m = String((e.body && e.body.error) || e.message || "");
  if (/car_limit/.test(m)) return tx.carLimit((e.body && e.body.carLimit) || 10);
  if (/VehicleAlreadyVerified/.test(m)) return tx.alreadyCertified;
  if (/account_service_unavailable|upstream|storage_unavailable/.test(m)) return tx.tryLater;
  return tx.failed(m.slice(0, 160));
}

// ------------------------------------------------------------------ the account

function findAccount(waitMs = 900) {
  return new Promise((resolve) => {
    let found = null;
    const on = (ev) => { const d = ev.detail; if (d && d.info && d.info.rdns === ACCOUNT_RDNS && d.provider) found = d.provider; };
    window.addEventListener("eip6963:announceProvider", on);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => { window.removeEventListener("eip6963:announceProvider", on); resolve(found); }, waitMs);
  });
}

async function signIn() {
  st.msg = null;
  const p = await findAccount();
  if (!p) return say(t().noAccount);
  try {
    busy(t().confirmAccount);
    const [account] = await p.request({ method: "eth_requestAccounts" });
    const ch = await api("/api/session/challenge", { address: account });
    const signature = await p.request({ method: "personal_sign", params: [ch.message, account] });
    await api("/api/session", { message: ch.message, ticket: ch.ticket, signature });
    st.provider = p;
    await afterSignIn();
  } catch (e) {
    if (e.body && e.body.error === "not_an_account") return say(t().notAnAccount);
    say(errorText(e));
  }
}

/** With a session: the account, then the logbook key (new, or to open). */
async function afterSignIn() {
  busy(t().loading);
  st.me = await api("/api/me");
  st.account = getAddress(st.me.account);
  if (!st.provider) st.provider = await findAccount(600); // a session from earlier: the account is needed to sign only
  try {
    st.keyRecord = (await api("/api/keys")).record;
    st.view = st.privateKey ? "cars" : "unlock";
  } catch (e) {
    if (e.status !== 404) throw e;
    st.keyRecord = null;
    st.view = "keyNew";
  }
  st.busy = null;
  if (st.view === "cars") return loadCars();
  render();
}

async function signOut() {
  try { await api("/api/session/end", {}); } catch { /* already out */ }
  Object.assign(st, { account: null, me: null, keyRecord: null, privateKey: null, cars: [], car: null, view: "start", msg: { text: t().signedOut, cls: "ok" } });
  render();
}

// ------------------------------------------------------------------ the logbook key

async function createKey(form) {
  const tx = t();
  const a = form.password.value, b = form.password2.value;
  if (a.length < 10) return say(tx.passwordShort);
  if (a !== b) return say(tx.passwordsDiffer);
  st.msg = null;
  busy(tx.creating);
  try {
    const k = await C.createLogbookKey(a, { lang: st.lang === "en" ? "en" : "it" });
    st.pending = k;
    st.words = k.words.split(" ");
    const pick = new Set();
    while (pick.size < 3) pick.add(1 + Math.floor((crypto.getRandomValues(new Uint8Array(1))[0] / 256) * 24));
    st.check = [...pick].sort((x, y) => x - y);
    st.view = "keyWords";
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

async function confirmWords(form) {
  const tx = t();
  const ok = st.check.every((n) => (form[`w${n}`].value || "").trim().toLowerCase() === st.words[n - 1]);
  if (!ok) return say(tx.wordsWrong);
  try {
    busy(tx.storing);
    await api("/api/keys", { record: st.pending.record });
    st.keyRecord = st.pending.record;
    st.privateKey = st.pending.privateKey;
    st.view = "cars"; // the words leave the screen before they leave the memory
    st.pending = null; st.words = null; st.check = null;
    doneWith("keyNew"); doneWith("keyWords");
    st.msg = null;
    await loadCars();
  } catch (e) { say(errorText(e)); }
}

async function unlock(form) {
  st.msg = null;
  busy(t().unlocking);
  try {
    st.privateKey = await C.unlockWithPassword(st.keyRecord, form.password.value);
  } catch (e) {
    // An earlier version (a password changed on another device and not yet known here): every version is tried.
    let opened = null;
    if (e.message === "wrong_password") {
      try {
        const { records } = await api("/api/keys/history");
        for (const r of records.slice().reverse()) { try { opened = await C.unlockWithPassword(r, form.password.value); break; } catch { /* next */ } }
      } catch { /* none */ }
    }
    if (!opened) return say(e.message === "wrong_password" ? t().wrongPassword : errorText(e));
    st.privateKey = opened;
  }
  doneWith("unlock");
  await loadCars();
}

async function recover(form) {
  const tx = t();
  const pw = form.password.value;
  if (pw.length < 10) return say(tx.passwordShort);
  st.msg = null;
  busy(tx.unlocking);
  try {
    st.privateKey = await C.unlockWithRecovery(st.keyRecord, form.words.value);
    const record = await C.changePassword(st.keyRecord, form.words.value, pw);
    await api("/api/keys", { record });
    st.keyRecord = record;
    doneWith("recover"); doneWith("unlock");
    await loadCars();
  } catch (e) { say(e.message === "wrong_recovery" ? tx.wrongWords : errorText(e)); }
}

// ------------------------------------------------------------------ reading the cars

/** A file from ChainIntegrate's gateway, checked against its fingerprint when known. */
async function fetchFile(ref, expectHash) {
  const m = /^ipfs:\/\/([A-Za-z0-9]{46,100})$/.exec(ref || "");
  if (!m) throw new Error("ref");
  const res = await fetch(GATEWAY + m[1]);
  if (!res.ok) throw new Error(`file ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (expectHash && C.fileHash(bytes) !== expectHash) throw new Error("fingerprint");
  return bytes;
}

/** The car's events (its details' versions and its entries), in steps the reading service accepts. */
async function carLogs(tokenId) {
  // Asked to the node each time (getBlockNumber may answer a cached number, missing what was just sealed).
  const latest = Number(await reader.send("eth_blockNumber", []));
  const out = [];
  for (let from = Number(CONFIG.deployBlock || 0); from <= latest; from += 90000) {
    const logs = await reader.getLogs({ address: CONFIG.vehicleRegistry, fromBlock: from, toBlock: Math.min(from + 89999, latest), topics: [null, tokenId] });
    for (const l of logs) { try { out.push({ ...IV.parseLog(l), blockNumber: l.blockNumber }); } catch { /* another event */ } }
  }
  return out;
}

async function readCar(tokenId, full) {
  const v = vehicles();
  const [vehicle, status, rawRef] = await Promise.all([v.vehicleOf(tokenId), v.statusOf(tokenId), v.getDataForTokenId(tokenId, RECORD_KEY)]);
  const ref = rawRef && rawRef !== "0x" ? toUtf8String(rawRef) : "";
  const car = { tokenId, vehicleId: vehicle.vehicleId, issuerRole: Number(vehicle.issuerRole), status: Number(status), ref, details: null, key: null, entries: [], unreadable: false };
  const logs = full ? await carLogs(tokenId) : [];
  const recordEvents = logs.filter((l) => l.name === "VehicleMinted" || l.name === "VehicleRecordUpdated");
  const latestRecord = recordEvents.filter((l) => toUtf8String(l.args.recordRef) === ref).pop();
  try {
    const bytes = await fetchFile(ref, latestRecord ? latestRecord.args.contentHash : null);
    const file = C.parseFile(bytes);
    car.key = await C.unwrapMine(file.keys, st.privateKey, st.keyRecord.publicKey);
    if (!car.key) throw new Error("no key");
    car.kid = file.kid;
    car.details = await C.decryptFile(car.key, bytes);
  } catch { car.unreadable = true; }
  if (full && car.key) {
    for (const l of logs.filter((x) => x.name === "EntryLogged")) {
      const e = { blockNumber: l.blockNumber, holder: l.args.holder, kmCommitment: l.args.kmCommitment, data: null, sealOk: false };
      try {
        const bytes = await fetchFile(toUtf8String(l.args.entryRef), l.args.contentHash);
        if (C.parseFile(bytes).kid === car.kid) {
          e.data = await C.decryptFile(car.key, bytes);
          e.sealOk = C.kmCommitment(e.data.km, e.data.salt) === l.args.kmCommitment;
        }
      } catch { /* left unreadable */ }
      car.entries.push(e);
    }
    // Mileage that goes down between readable, sealed entries (in the order they were sealed).
    let prev = null;
    for (const e of car.entries) {
      if (!e.data || !e.sealOk) continue;
      if (prev && Number(e.data.km) < Number(prev.data.km)) e.down = Number(prev.data.km);
      prev = e;
    }
  }
  return car;
}

async function loadCars() {
  busy(t().loading);
  try {
    st.me = await api("/api/me");
    const ids = await vehicles().tokenIdsOf(st.account);
    st.cars = await Promise.all(ids.map((tid) => readCar(tid, false)));
    st.view = "cars";
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

async function openCar(tokenId) {
  busy(t().loading);
  try {
    st.car = await readCar(tokenId, true);
    st.view = "car";
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

// ------------------------------------------------------------------ writing

/** Stores an encrypted file: { ref, hash }. */
async function store(bytes) {
  busy(t().storing);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  const r = await api("/api/files", { purpose: "data", data: btoa(s) });
  if (r.keccak256 !== C.fileHash(bytes)) throw new Error("fingerprint");
  return { ref: r.uri, hash: r.keccak256 };
}

/** Sends a call to the vehicle registry from the account and waits for it to be sealed. */
async function send(data) {
  if (!st.provider) st.provider = await findAccount();
  if (!st.provider) throw new Error(t().noAccount);
  busy(t().confirmAccount);
  const hash = await st.provider.request({ method: "eth_sendTransaction", params: [{ from: st.account, to: CONFIG.vehicleRegistry, data, value: "0x0" }] });
  busy(t().sealing);
  for (let i = 0; i < 120; i++) {
    const receipt = await reader.getTransactionReceipt(hash).catch(() => null);
    if (receipt) { if (receipt.status !== 1) throw new Error("reverted"); return receipt; }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error("timeout");
}

async function addCar(form) {
  const tx = t();
  const vin = form.vin.value.toUpperCase().replace(/[\s.-]/g, "");
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return say(tx.badVin);
  const make = form.make.value.trim(), model = form.model.value.trim();
  if (!make || !model) return say(tx.needMake);
  const year = Number(form.year.value);
  if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) return say(tx.badYear);
  const km = Number(form.km.value);
  if (!Number.isInteger(km) || km < 0 || km > 5000000) return say(tx.badKm);
  st.msg = null;
  try {
    busy(tx.encrypting);
    const { vehicleId, checkDigit } = await api("/api/vehicle-id", { vin });
    if (checkDigit === "mismatch" && !st.vinWarned) { st.vinWarned = true; return say(tx.vinCheck, "warn"); }
    st.vinWarned = false;
    const key = C.newCarKey();
    const details = { v: 1, vin, make, model, trim: form.trim.value.trim(), year, plate: form.plate.value.trim().toUpperCase(), created: new Date().toISOString() };
    const file = await C.encryptFile(key, "car:1", details, [await C.wrapFor(st.keyRecord.publicKey, key)]);
    const rec = await store(file);
    const receipt = await send(IV.encodeFunctionData("mint", [vehicleId, rec.hash, toUtf8Bytes(rec.ref)]));
    // The new car: from its VehicleMinted event. Then the starting mileage, as the logbook's first entry.
    const minted = receipt.logs.map((l) => { try { return l.address.toLowerCase() === CONFIG.vehicleRegistry.toLowerCase() ? IV.parseLog(l) : null; } catch { return null; } }).find((x) => x && x.name === "VehicleMinted");
    if (!minted) throw new Error("no car in the receipt");
    const tokenId = minted.args.tokenId;
    await writeEntry(tokenId, key, "car:1", { kind: "start", date: new Date().toISOString().slice(0, 10), km });
    doneWith("add");
    st.msg = { text: tx.saved, cls: "ok" };
    await loadCars();
  } catch (e) { say(errorText(e)); }
}

async function writeEntry(tokenId, key, kid, entry) {
  busy(t().encrypting);
  const salt = C.newSalt();
  const file = await C.encryptFile(key, kid, { v: 1, ...entry, salt });
  const rec = await store(file);
  await send(IV.encodeFunctionData("logEntry", [tokenId, C.kmCommitment(entry.km, salt), rec.hash, toUtf8Bytes(rec.ref)]));
}

async function addEntry(form) {
  const tx = t();
  const km = Number(form.km.value);
  if (!Number.isInteger(km) || km < 0 || km > 5000000) return say(tx.badKm);
  const date = form.date.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Date.parse(date) > Date.now() + 86400000) return say(tx.badDate);
  const cost = form.cost.value.trim() ? Math.round(Number(form.cost.value.replace(",", ".")) * 100) : null;
  if (cost !== null && !(cost >= 0)) return say(tx.failed(tx.cost));
  st.msg = null;
  try {
    await writeEntry(st.car.tokenId, st.car.key, st.car.kid, { kind: form.kind.value, date, km, ...(cost !== null ? { costCents: cost } : {}), note: form.note.value.trim().slice(0, 1000) });
    doneWith("entry");
    st.msg = { text: tx.saved, cls: "ok" };
    await openCar(st.car.tokenId);
  } catch (e) { say(errorText(e)); }
}

// ------------------------------------------------------------------ views

// Each submission starts by taking the previous message away.
const form = (onsubmit, ...children) => h("form", { onsubmit: (e) => { e.preventDefault(); st.msg = null; onsubmit(e.target); }, autocomplete: "off" }, ...children);
const submit = (label) => h("button", { type: "submit", class: "primary", disabled: st.busy ? true : null }, label);

function viewStart() {
  const tx = t();
  return h("section", { class: "hero" },
    h("h1", {}, tx.welcome), h("p", { class: "lead" }, tx.welcomeLead),
    btn(tx.signIn, signIn, "primary"),
    h("p", { class: "small" }, h("a", { href: "/#start" }, tx.getAccount)));
}

function viewKeyNew() {
  const tx = t();
  return h("section", { class: "panel" }, h("h2", {}, tx.keyNewTitle), h("p", { class: "dim" }, tx.keyNewLead),
    form(createKey,
      field(tx.password, { type: "password", name: "password", autocomplete: "new-password", required: true }),
      field(tx.password2, { type: "password", name: "password2", autocomplete: "new-password", required: true }),
      submit(tx.create)));
}

function viewKeyWords() {
  const tx = t();
  return h("section", { class: "panel" }, h("h2", {}, tx.wordsTitle), h("p", { class: "dim" }, tx.wordsLead),
    h("ol", { class: "words" }, st.words.map((w) => h("li", {}, w))),
    form(confirmWords, st.check.map((n) => field(tx.wordsCheck(n), { type: "text", name: `w${n}`, autocapitalize: "none", spellcheck: "false", required: true })), submit(tx.wordsDone)));
}

function viewUnlock() {
  const tx = t();
  return h("section", { class: "panel" }, h("h2", {}, tx.unlockTitle), h("p", { class: "dim" }, tx.unlockLead),
    form(unlock, field(tx.password.replace(/ \(.*\)$/, ""), { type: "password", name: "password", autocomplete: "current-password", required: true }), submit(tx.unlock)),
    btn(tx.lostPassword, () => { st.msg = null; st.view = "recover"; render(); }, "link"));
}

function viewRecover() {
  const tx = t();
  return h("section", { class: "panel" }, h("h2", {}, tx.unlockTitle), h("p", { class: "dim" }, tx.recoveryLead),
    form(recover,
      h("label", {}, tx.recoveryWords, h("textarea", { name: "words", rows: "4", autocapitalize: "none", spellcheck: "false", required: true })),
      field(tx.newPassword, { type: "password", name: "password", autocomplete: "new-password", required: true }),
      submit(tx.restore)),
    btn(tx.back, () => { st.msg = null; st.view = "unlock"; render(); }, "link"));
}

function statusTag(car) {
  const tx = t();
  if (car.status === 2) return h("span", { class: "tag off" }, tx.replaced);
  if (car.status === 3) return h("span", { class: "tag warn" }, tx.disputed);
  return car.issuerRole ? h("span", { class: "tag ok" }, tx.certified) : h("span", { class: "tag" }, tx.ownCar);
}
const carName = (car) => (car.details ? [car.details.make, car.details.model, car.details.trim].filter(Boolean).join(" ") : t().unreadable);

function viewCars() {
  const tx = t();
  const max = st.me && st.me.carLimit;
  return h("section", {},
    h("div", { class: "row" }, h("h2", {}, tx.myCars), btn(tx.addCar, () => { st.msg = null; st.view = "add"; render(); }, "primary small")),
    h("p", { class: "dim small" }, tx.carsCount(st.cars.length, max)),
    st.cars.length
      ? h("ul", { class: "cars" }, st.cars.map((c) => h("li", {}, h("button", { type: "button", class: "car", onclick: () => openCar(c.tokenId) },
          h("span", { class: "car-name" }, carName(c)),
          h("span", { class: "car-sub" }, c.details ? [c.details.year, c.details.plate].filter(Boolean).join(" · ") : ""),
          statusTag(c)))))
      : h("p", { class: "empty" }, tx.noCars));
}

function viewAdd() {
  const tx = t();
  const year = new Date().getFullYear();
  return h("section", { class: "panel" }, h("h2", {}, tx.addTitle),
    form(addCar,
      field(tx.vin, { type: "text", name: "vin", maxlength: "24", autocapitalize: "characters", spellcheck: "false", required: true }, tx.vinHint),
      h("div", { class: "grid2" },
        field(tx.make, { type: "text", name: "make", maxlength: "40", required: true }),
        field(tx.model, { type: "text", name: "model", maxlength: "60", required: true }),
        field(tx.trim, { type: "text", name: "trim", maxlength: "60" }),
        field(tx.year, { type: "number", name: "year", min: "1900", max: String(year + 1), inputmode: "numeric", required: true }),
        field(tx.plate, { type: "text", name: "plate", maxlength: "12", autocapitalize: "characters" }, tx.plateHint),
        field(tx.startKm, { type: "number", name: "km", min: "0", inputmode: "numeric", required: true })),
      submit(tx.save)),
    btn(tx.back, () => { st.msg = null; st.view = "cars"; render(); }, "link"));
}

function viewCar() {
  const tx = t();
  const c = st.car;
  const d = c.details || {};
  const rows = [[tx.vin.replace(/ \(.*\)$/, ""), d.vin], [tx.plate.replace(/ \(.*\)$/, ""), d.plate], [tx.year, d.year]].filter((r) => r[1]);
  return h("section", {},
    btn("← " + tx.backToCars, () => { st.msg = null; st.view = "cars"; loadCars(); }, "link"),
    h("div", { class: "row" }, h("h2", {}, carName(c)), statusTag(c)),
    c.unreadable ? h("p", { class: "warn" }, tx.unreadable) : h("dl", { class: "details" }, rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])),
    h("div", { class: "row" }, h("h3", {}, tx.story), c.key ? btn(tx.newEntry, () => { st.msg = null; st.view = "entry"; render(); }, "primary small") : null),
    c.entries.length
      ? h("ul", { class: "entries" }, c.entries.slice().reverse().map((e) => h("li", {},
          e.data
            ? [h("div", { class: "entry-head" }, h("b", {}, (tx.kinds[e.data.kind] || e.data.kind)), h("span", { class: "dim" }, fmtDate(e.data.date))),
               h("div", { class: "entry-km" }, tx.lastKm(Number(e.data.km)), " ", e.sealOk ? h("span", { class: "seal ok", title: tx.kmOk }, "✓ " + tx.kmOk) : h("span", { class: "seal bad" }, tx.kmBad)),
               e.down ? h("p", { class: "warn small" }, tx.kmDown(e.down, Number(e.data.km))) : null,
               e.data.costCents !== undefined ? h("div", { class: "dim small" }, `€ ${(e.data.costCents / 100).toFixed(2)}`) : null,
               e.data.note ? h("p", { class: "note" }, e.data.note) : null]
            : h("span", { class: "dim" }, tx.unreadable))))
      : h("p", { class: "empty" }, tx.noEntries));
}

function viewEntry() {
  const tx = t();
  const today = new Date().toISOString().slice(0, 10);
  const kinds = ["fuel", "service", "repair", "tyres", "inspection", "km", "note"];
  return h("section", { class: "panel" }, h("h2", {}, tx.newEntry), h("p", { class: "dim" }, carName(st.car)),
    form(addEntry,
      h("label", {}, tx.kind, h("select", { name: "kind" }, kinds.map((k) => h("option", { value: k }, tx.kinds[k])))),
      h("div", { class: "grid2" },
        field(tx.date, { type: "date", name: "date", value: today, max: today, required: true }),
        field(tx.km, { type: "number", name: "km", min: "0", inputmode: "numeric", required: true })),
      field(tx.cost, { type: "text", name: "cost", inputmode: "decimal" }),
      h("label", {}, tx.note, h("textarea", { name: "note", rows: "3", maxlength: "1000" }), h("span", { class: "hint" }, tx.noteHint)),
      submit(tx.saveEntry)),
    btn(tx.back, () => { st.msg = null; st.view = "car"; render(); }, "link"));
}

/** The values typed in the form on screen, by field name (kept in memory only, never stored). */
function keepDraft() {
  if (!st.shown) return;
  const d = {};
  for (const el of document.querySelectorAll("#app form [name]")) d[el.name] = el.value;
  if (Object.keys(d).length) st.drafts[st.shown] = d;
}
function restoreDraft() {
  const d = st.drafts[st.view];
  if (!d) return;
  for (const el of document.querySelectorAll("#app form [name]")) if (d[el.name] !== undefined) el.value = d[el.name];
}
/** After a successful save: the view's form starts empty next time. */
const doneWith = (view) => { delete st.drafts[view]; if (st.shown === view) st.shown = null; }; // not saved again on the next redraw

function render() {
  const tx = t();
  keepDraft();
  document.documentElement.lang = st.lang;
  document.title = tx.title;
  const views = { start: viewStart, keyNew: viewKeyNew, keyWords: viewKeyWords, unlock: viewUnlock, recover: viewRecover, cars: viewCars, add: viewAdd, car: viewCar, entry: viewEntry };
  document.getElementById("app").replaceChildren(...[
    h("header", { class: "top" },
      h("a", { class: "brand", href: "/" }, h("span", { class: "logo" }, "Car", h("b", {}, "Trace")), h("span", { class: "dim" }, " · " + tx.brandSub)),
      h("div", { class: "top-actions" },
        btn(tx.lang, () => { st.lang = st.lang === "it" ? "en" : "it"; try { localStorage.setItem("cartrace.lang", st.lang); } catch { /* private mode */ } st.msg = null; render(); }, "ghost small"),
        st.account ? btn(tx.signOut, signOut, "ghost small") : null)),
    st.msg ? h("div", { class: "msg " + st.msg.cls, role: "status" }, st.msg.text) : null,
    h("main", {}, (views[st.view] || viewStart)()),
    st.busy ? h("div", { class: "busy", role: "status" }, h("span", { class: "spin" }), st.busy) : null,
    h("footer", { class: "foot" }, h("a", { href: st.lang === "en" ? "/en/privacy.html" : "/privacy.html" }, tx.privacy), " · ", h("a", { href: st.lang === "en" ? "/en/termini.html" : "/termini.html" }, tx.terms)),
  ].filter(Boolean));
  restoreDraft();
  st.shown = st.view;
}

window.addEventListener("DOMContentLoaded", async () => {
  render();
  // A session from earlier (the cookie): straight to the logbook key.
  try { await afterSignIn(); } catch { st.view = "start"; st.busy = null; render(); }
});
