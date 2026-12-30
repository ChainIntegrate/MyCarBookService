"use strict";
// CarTrace's owners' space (/app/): sign-in with the ChainIntegrate Account, the logbook key (password and recovery
// code, docs/DESIGN.md §5.6), my cars, adding a car, a car's story with its sealed mileage, a new entry. Phone first;
// the same page runs on a computer with the extension and in the ChainIntegrate Account app.
//
// - Only the ChainIntegrate Account (EIP-6963 "it.chainintegrate.account") is used: CarTrace serves those accounts.
// - Readings: CarTrace's /api/rpc (ChainIntegrate's node). Operations: the account (eth_sendTransaction), which shows
//   its own confirmation and has them sent. Files: /api/files (only encrypted), read back from ChainIntegrate's gateway.
// - The logbook key is opened in this page only, never sent. It stays in memory, or, if the owner chooses, on this
//   device for 12 hours (device.js: a key the browser cannot export), with what is being typed, so a page closed by
//   the phone in the background comes back open where it was.

const { JsonRpcProvider, FetchRequest, Contract, Interface, getAddress, isAddress, toUtf8String, toUtf8Bytes, keccak256, id } = require("ethers");
const C = require("../lib/crypto");
const device = require("./device");
const { carStats, vinCheck } = require("./stats");
const P = require("./people");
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
  "function verifiedTokenOf(bytes32) view returns (bytes32)",
  "function pendingTransferOf(bytes32) view returns (address)",
  "function offerTransfer(bytes32 tokenId, address to)",
  "function cancelTransferOffer(bytes32 tokenId)",
  "function acceptTransfer(bytes32 tokenId)",
  "event TransferOffered(bytes32 indexed tokenId, address indexed from, address indexed to)",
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
  privateKey: null, // CryptoKey: in memory, and on this device when the owner chose to keep it (device.js)
  keptUntil: null, // until when this device keeps the key (ms), or null
  view: "start", // start | keyNew | keyWords | unlock | recover | cars | add | car | entry
  words: null, // the recovery code, shown once
  check: null, // the words asked back
  cars: [],
  car: null,
  uses: [], // other owners' cars this account may use, or is invited to
  toConfirm: {}, // the owner's cars with entries waiting, by car
  msg: null,
  busy: null,
  sellMove: false, // the offer goes to another account of the same owner
  folds: {}, storyAll: false, // the parts of the page the client opened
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
/** A value in a list of details: a code (VIN, plate) stays on one line and in fixed-width type, any other text wraps. */
const dd = (v) => h("dd", { class: /^[A-Z0-9-]{5,17}$/.test(String(v)) ? "code" : null }, String(v));
const btn = (label, onclick, cls = "") => h("button", { type: "button", class: cls, onclick, disabled: st.busy ? true : null }, label);
/** The page's icon button that reads it again; its name is the word "Refresh". */
const refreshBtn = () => h("button", { type: "button", class: "ghost icon", "aria-label": t().refresh, title: t().refresh, disabled: st.busy ? true : null, onclick: () => { st.msg = null; refresh(); } }, h("span", { "aria-hidden": "true" }, "↻"));
/** The button for the most frequent act; `about` (an element's id) says to a screen reader which car it is for. */
const newEntryBtn = (onclick, about) => h("button", { type: "button", class: "primary wide", "aria-describedby": about, disabled: st.busy ? true : null, onclick }, h("span", { "aria-hidden": "true" }, "+ "), t().newEntry);
const startEntry = () => { st.msg = null; st.photos = []; st.view = "entry"; render(); };
/** On the car's page it stays at the bottom of the screen while the page scrolls. */
const entryBar = () => h("div", { class: "entry-bar" }, newEntryBtn(startEntry));
/** A part of the page closed until asked for; it stays as it was left when the page is drawn again. */
const fold = (key, title, ...children) => h("details", { class: "fold", open: st.folds[key] ? true : null, ontoggle: (e) => { st.folds[key] = e.target.open; } }, h("summary", {}, title), h("div", { class: "fold-in" }, children));
const field = (label, attrs, hint) => h("label", {}, label, h("input", attrs), hint ? h("span", { class: "hint" }, hint) : null);
/** The eye on a password's button: open, or crossed out while the password is readable. */
function eye(crossed) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0" + (crossed ? "M4 4l16 16" : ""));
  svg.append(path);
  return svg;
}
/** A password with its "show" button. Every redraw (so every submission too) hides it again. */
function passwordField(label, name, autocomplete) {
  const id = `pw-${name}`;
  const input = h("input", { id, type: "password", name, autocomplete, autocapitalize: "none", spellcheck: "false", required: true });
  const toggle = h("button", { type: "button", class: "pw-show", onclick: () => { input.type = input.type === "password" ? "text" : "password"; draw(); } });
  const draw = () => {
    const shown = input.type === "text";
    toggle.replaceChildren(eye(shown));
    toggle.title = shown ? t().hidePassword : t().showPassword;
    toggle.setAttribute("aria-label", toggle.title);
  };
  draw();
  return h("div", { class: "pw" }, h("label", { for: id }, label), h("div", { class: "pw-box" }, input, toggle)); // the button stays out of the label
}
const say = (text, cls = "err") => { st.msg = { text, cls }; st.busy = null; render(); };
const busy = (text) => { st.busy = text; render(); };
const fmtMonth = (d) => new Date(d).toLocaleDateString(st.lang === "it" ? "it-IT" : "en-GB", { month: "short", year: "numeric" });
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
  if (/admin_only/.test(m)) return tx.needAdmin;
  if (/cartrace_not_enabled/.test(m)) return tx.notEnabled;
  if (/rate_limited/.test(m)) return tx.tooMany;
  if (/daily_limit/.test(m)) return tx.dayLimit;
  if (/too_many_people/.test(m)) return tx.tooManyPeople;
  if (/too_many_waiting/.test(m)) return tx.tooManyWaiting;
  if (/not_allowed_here/.test(m)) return tx.noLongerUses;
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
    st.connected = true;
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
    if (!st.privateKey) {
      const kept = await device.recall(st.account, st.keyRecord.publicKey);
      if (kept) { st.privateKey = kept.privateKey; st.keptUntil = kept.until; }
    }
    st.view = st.privateKey ? "cars" : "unlock";
  } catch (e) {
    if (e.status !== 404) throw e;
    st.keyRecord = null;
    st.view = "keyNew";
  }
  st.busy = null;
  if (st.view === "cars") { await loadCars(); return resumeWork(); }
  render();
}

/** Keeps the opened key on this device when the owner ticked the box (form.keep). */
async function keepKey(form) {
  st.keptUntil = null;
  if (form.keep && form.keep.checked) st.keptUntil = await device.remember(st.account, st.keyRecord.publicKey, st.privateKey);
  else await device.forget();
}

// The views whose typing is kept on the device (a review goes back to its form: nothing is sealed on resuming).
const RESUMABLE = { add: "add", entry: "entry", editCar: "editCar", sell: "sell", review: null };

/** On leaving the page (the phone's background, the camera): what is being typed, while the key is kept. */
function saveWork() {
  if (!st.privateKey || !st.keptUntil || !st.account) return;
  const view = st.view === "review" ? (st.review && st.review.back) : st.view;
  if (!view || !Object.prototype.hasOwnProperty.call(RESUMABLE, view) || view === "review") { device.keepWork(st.account, st.keptUntil, null); return; }
  keepDraft();
  device.keepWork(st.account, st.keptUntil, {
    view,
    tokenId: st.car && view !== "add" ? String(st.car.tokenId) : null,
    drafts: { [view]: st.drafts[view] || null },
    move: st.sellMove,
    photos: view === "entry" ? (st.photos || []).map((p) => ({ bytes: p.bytes, w: p.w, h: p.h })) : [],
  });
}

/** After the page came back: the form that was on screen, with what was typed. */
async function resumeWork() {
  const w = await device.takeWork(st.account);
  if (!w || !w.view) return;
  if (w.tokenId) {
    const used = w.view === "entry" && st.uses.some((u) => u.tokenId === w.tokenId && u.status === "active");
    if (!used && !st.cars.some((c) => String(c.tokenId) === w.tokenId)) return; // no longer this account's
    await (used ? openUse : openCar)(w.tokenId);
    if (!st.car || String(st.car.tokenId) !== w.tokenId || (w.view === "entry" && !st.car.key && !st.car.use)) return;
  }
  if (w.drafts && w.drafts[w.view]) st.drafts[w.view] = w.drafts[w.view];
  if (w.view === "entry") st.photos = (w.photos || []).map((p) => ({ ...p, url: URL.createObjectURL(new Blob([p.bytes], { type: "image/jpeg" })) }));
  if (w.view === "sell") { st.sellResults = []; st.sellChosen = null; st.sellMove = Boolean(w.move); }
  st.view = w.view;
  st.msg = { text: t().resumed, cls: "ok" };
  render();
}

async function signOut() {
  try { await api("/api/session/end", {}); } catch { /* already out */ }
  await device.forget();
  try { await caches.delete(FILE_CACHE); } catch { /* none */ }
  Object.assign(st, { myProfile: null, account: null, me: null, keyRecord: null, privateKey: null, keptUntil: null, connected: false, drafts: {}, cars: [], car: null, uses: [], toConfirm: {}, seenBlock: null, view: "start", msg: { text: t().signedOut, cls: "ok" } });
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
    st.pending = { ...k, keep: Boolean(form.keep && form.keep.checked) };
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
    await keepKey({ keep: { checked: st.pending.keep } });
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
  await keepKey(form);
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
    await keepKey(form);
    doneWith("recover"); doneWith("unlock");
    await loadCars();
  } catch (e) { say(e.message === "wrong_recovery" ? tx.wrongWords : errorText(e)); }
}

// ------------------------------------------------------------------ reading the cars

/** A file from ChainIntegrate's gateway, checked against its fingerprint when known. */
/** fn over items, at most n at a time; the results in the items' order. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

// Files are encrypted and never change (their address comes from their content): this device keeps a copy of each
// one read (Cache Storage), so a page reopened by the phone does not download them all again. Erased at "Sign out".
const FILE_CACHE = "cartrace-files";
async function cachedFetch(url) {
  let cache = null;
  try { cache = await caches.open(FILE_CACHE); const hit = await cache.match(url); if (hit) return hit; } catch { /* no cache */ }
  let res;
  try { res = await fetch(url); } catch {
    await new Promise((r) => setTimeout(r, 1500)); // the phone's network waking up after the background: once more
    res = await fetch(url);
  }
  if (res.ok && cache) { try { await cache.put(url, res.clone()); } catch { /* full: read without keeping */ } }
  return res;
}
async function fetchFile(ref, expectHash) {
  const m = /^ipfs:\/\/([A-Za-z0-9]{46,100})$/.exec(ref || "");
  if (!m) throw new Error("ref");
  const res = await cachedFetch(GATEWAY + m[1]);
  if (!res.ok) throw new Error(`file ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (expectHash && C.fileHash(bytes) !== expectHash) {
    try { (await caches.open(FILE_CACHE)).delete(GATEWAY + m[1]); } catch { /* none */ }
    throw new Error("fingerprint");
  }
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

/** A car as its files tell it; `holder` is whose car it is (this account's, unless it only uses it). */
async function readCar(tokenId, full, holder = st.account) {
  const v = vehicles();
  const [vehicle, status, rawRef] = await Promise.all([v.vehicleOf(tokenId), v.statusOf(tokenId), v.getDataForTokenId(tokenId, RECORD_KEY)]);
  const ref = rawRef && rawRef !== "0x" ? toUtf8String(rawRef) : "";
  const car = { tokenId, vehicleId: vehicle.vehicleId, issuer: getAddress(vehicle.issuer), issuerRole: Number(vehicle.issuerRole), status: Number(status), ref, details: null, key: null, entries: [], unreadable: false };
  const logs = full ? await carLogs(tokenId) : [];
  const recordEvents = logs.filter((l) => l.name === "VehicleMinted" || l.name === "VehicleRecordUpdated");
  const latestRecord = recordEvents.filter((l) => toUtf8String(l.args.recordRef) === ref).pop();
  car.pending = ZERO_ADDRESS;
  try { car.pending = getAddress(await v.pendingTransferOf(tokenId)); } catch (e) { if (e.code !== "CALL_EXCEPTION") throw e; }
  car.keyring = {}; // the car's keys this owner holds, by their name (car:1, car:2…)
  car.kids = new Set(); // every key name the car's files use, readable or not (a new key takes the next one)
  try {
    const bytes = await fetchFile(ref, latestRecord ? latestRecord.args.contentHash : null);
    const file = C.parseFile(bytes);
    car.kids.add(file.kid);
    car.key = await C.unwrapMine(file.keys, st.privateKey, st.keyRecord.publicKey);
    if (!car.key) throw new Error("no key");
    car.kid = file.kid;
    car.wraps = file.keys; // kept as they are in a new version of the details
    car.keyring[file.kid] = car.key;
    car.details = await C.decryptFile(car.key, bytes);
  } catch { car.unreadable = true; }
  // Earlier versions of the details may hold keys of earlier periods (a handover without the entries starts a new
  // key): the ones this owner can open read its own older entries.
  // What each later version was: an offer to another account, a car received, or an update.
  const versionKind = {};
  if (full) {
    const versions = [];
    for (const l of recordEvents) {
      try {
        const bytes = await fetchFile(toUtf8String(l.args.recordRef), l.args.contentHash);
        const f = C.parseFile(bytes);
        car.kids.add(f.kid);
        const k = await C.unwrapMine(f.keys, st.privateKey, st.keyRecord.publicKey);
        if (k && !car.keyring[f.kid]) car.keyring[f.kid] = k;
        versions.push({ l, bytes, kid: f.kid });
      } catch { /* not readable */ }
    }
    // From the latest back: a car offered with its entries brings the keys of all that came before (`ring`).
    for (const x of versions.slice().reverse()) {
      if (!car.keyring[x.kid]) continue;
      try { x.details = await C.decryptFile(car.keyring[x.kid], x.bytes); } catch { continue; }
      for (const [kid, raw] of Object.entries(x.details.ring || {})) {
        try { if (/^car:\d+$/.test(kid) && !car.keyring[kid]) car.keyring[kid] = C.unb64(raw, 32); } catch { /* not a key */ }
      }
    }
    // A receipt or a move is one version alone: the later ones repeat its date.
    let received = null, moved = null, access = null;
    for (const { l, details: d } of versions) {
      if (!d) continue;
      const after = (when) => when && (!d.offeredTo || when > (d.offeredAt || ""));
      if (l.name === "VehicleRecordUpdated") versionKind[l.blockNumber] = after(d.moved) && d.moved !== moved ? "moved" : after(d.received) && d.received !== received ? "received" : d.offeredTo ? "offered" : d.access && d.access !== access ? "access" : "updated";
      if (d.moved) moved = d.moved;
      if (d.received) received = d.received;
      if (d.access) access = d.access;
    }
  }
  // The details' later versions, each at the time it was sealed (the block's time).
  car.updates = [];
  const blocks = await pool(recordEvents.filter((x) => x.name === "VehicleRecordUpdated"), 4, async (l) => [l, await reader.getBlock(l.blockNumber).catch(() => null)]);
  for (const [l, b] of blocks) {
    if (b) car.updates.push({ date: new Date(b.timestamp * 1000).toISOString().slice(0, 10), blockNumber: l.blockNumber, kind: versionKind[l.blockNumber] || "updated" });
  }
  if (full && car.key) {
    // The entries' files a few at a time (each is downloaded once per device, then read from its copy).
    car.entries = await pool(logs.filter((x) => x.name === "EntryLogged"), 4, async (l) => {
      const e = { blockNumber: l.blockNumber, holder: getAddress(l.args.holder), kmCommitment: l.args.kmCommitment, data: null, sealOk: false };
      e.previous = e.holder !== holder && !((car.details && car.details.movedFrom) || []).includes(e.holder); // written by an earlier owner, not by this one from another account
      try {
        const bytes = await fetchFile(toUtf8String(l.args.entryRef), l.args.contentHash);
        car.kids.add(C.parseFile(bytes).kid);
        const k = car.keyring[C.parseFile(bytes).kid];
        if (k) {
          e.kid = C.parseFile(bytes).kid;
          e.data = await C.decryptFile(k, bytes);
          e.sealOk = C.kmCommitment(e.data.km, e.data.salt) === l.args.kmCommitment;
        }
      } catch { /* left unreadable */ }
      return e;
    });
    // The story in the order things happened (an old invoice can be added later): by the entry's date, then by when
    // it was sealed. Mileage that goes down in that order, between readable sealed entries, is flagged.
    const day = (e) => (e.data && /^\d{4}-\d{2}-\d{2}$/.test(e.data.date) ? e.data.date : "9999-12-31");
    car.entries.sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : a.blockNumber - b.blockNumber));
    let prev = null;
    for (const e of car.entries) {
      if (!e.data || !e.sealOk) continue;
      if (prev && Number(e.data.km) < Number(prev.data.km)) e.down = Number(prev.data.km);
      prev = e;
    }
    // After the purchase of a used car, a reading below the km of the purchase.
    const since = car.details && car.details.since;
    if (since && since.how === "used") for (const e of car.entries) if (e.data && e.sealOk && !e.down && e.data.date >= since.date && Number(e.data.km) < Number(since.km)) e.down = Number(since.km);
    // An entry dated before the car's registration.
    const reg = car.details && car.details.registered;
    if (reg) for (const e of car.entries) if (e.data && e.data.date < reg) e.beforeRegistration = true;
  }
  return car;
}

async function loadCars() {
  busy(t().loading);
  try {
    st.me = await api("/api/me");
    const ids = await vehicles().tokenIdsOf(st.account);
    st.cars = await Promise.all(ids.map((tid) => readCar(tid, false)));
    st.offered = await offeredToMe();
    await loadMine();
    if (!st.myProfile) { try { st.myProfile = await api("/api/profiles/me"); } catch { st.myProfile = null; } }
    st.view = "cars";
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

/** The page on screen, read again. A car that has passed to another account in the meantime leaves the list. */
async function refresh() {
  if (st.busy || !["cars", "car"].includes(st.view)) return;
  busy(t().loading);
  try {
    if (st.view === "car" && st.car.use) {
      await loadMine();
      if (st.uses.some((u) => u.tokenId === st.car.tokenId && u.status === "active")) return await openUse(st.car.tokenId);
      st.msg = { text: t().noLongerUses, cls: "warn" };
      return await loadCars();
    }
    const mine = (await vehicles().tokenIdsOf(st.account)).map(String);
    const gone = st.view === "car" ? !mine.includes(String(st.car.tokenId)) : st.cars.some((c) => !mine.includes(String(c.tokenId)));
    if (gone) st.msg = { text: t().carPassed, cls: "ok" };
    if (st.view === "car" && !gone) await openCar(st.car.tokenId);
    else await loadCars();
  } catch (e) { say(errorText(e)); }
}

/**
 * What another account did while this page was open (a car accepted, offered, an offer withdrawn) shows by itself: a
 * few light readings while the list or a car is on screen, and the whole page read again only when something changed.
 */
const WATCH_MS = 20000;
let watching = false;
const watchable = () => st.privateKey && !st.busy && !st.lightbox && ["cars", "car"].includes(st.view) && st.seenBlock && document.visibilityState === "visible";
async function changedElsewhere() {
  const v = vehicles();
  const mine = (await v.tokenIdsOf(st.account)).map(String).sort().join();
  if (mine !== st.cars.map((c) => String(c.tokenId)).sort().join()) return true;
  if (st.view === "car" && !st.car.use && getAddress(await v.pendingTransferOf(st.car.tokenId)) !== st.car.pending) return true;
  for (const c of st.offered || []) if (getAddress(await v.pendingTransferOf(c.tokenId)) !== st.account) return true;
  if (peopleMark(await api("/api/people/mine")) !== st.peopleMark) return true;
  const latest = Number(await reader.send("eth_blockNumber", []));
  if (latest <= st.seenBlock) return false;
  if (latest - st.seenBlock > 90000) return true;
  const offers = await offersToMe(st.seenBlock + 1, latest);
  st.seenBlock = latest;
  if (offers.length) st.newOffer = true;
  return Boolean(st.newOffer) && st.view === "cars"; // on a car's page the offer waits for the list, read again on the way back
}
async function watch() {
  if (watching || !watchable()) return;
  watching = true;
  const view = st.view, car = st.car;
  try { if (await changedElsewhere() && watchable() && st.view === view && st.car === car) await refresh(); } catch { /* the next time */ }
  watching = false;
}

/** The offers made to this account between two blocks (at most 90,000 apart). */
const offersToMe = (fromBlock, toBlock) => reader.getLogs({ address: CONFIG.vehicleRegistry, fromBlock, toBlock,
  topics: [IV.getEvent("TransferOffered").topicHash, null, null, "0x" + st.account.slice(2).toLowerCase().padStart(64, "0")] });

/** The cars offered to this account and still waiting: from the offers' events, checked on the registry. */
async function offeredToMe() {
  const latest = Number(await reader.send("eth_blockNumber", []));
  const ids = new Set();
  for (let from = Number(CONFIG.deployBlock || 0); from <= latest; from += 90000) {
    const logs = await offersToMe(from, Math.min(from + 89999, latest));
    for (const l of logs) ids.add(l.topics[1]);
  }
  const out = [];
  for (const tid of ids) {
    if (getAddress(await vehicles().pendingTransferOf(tid)) !== st.account) continue;
    out.push(await readCar(tid, false));
  }
  st.seenBlock = latest;
  st.newOffer = false;
  return out;
}

async function openCar(tokenId, view = "car") {
  if (!st.car || st.car.tokenId !== tokenId) { st.statsPeriod = "last12"; st.storyAll = false; }
  busy(t().loading);
  try {
    const car = await readCar(tokenId, true);
    await loadPeople(car);
    await loadMine();
    st.car = car;
    st.photos = view === "entry" ? [] : st.photos;
    st.view = view === "entry" && !car.key ? "car" : view;
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

// ------------------------------------------------------------------ people who use a car (docs/DESIGN.md §5.7)

const toB64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** What /api/people/mine says, in short: when it changes, the page on screen is read again. */
const peopleMark = (m) => JSON.stringify([m.uses.map((u) => [u.tokenId, u.scope, u.status, u.card, u.entries.map((e) => [e.id, e.status])]), m.toConfirm, m.accepted]);

/** The cars this account may use or is invited to, and how many entries wait on its own cars. */
async function loadMine() {
  let m;
  try { m = await api("/api/people/mine"); } catch (e) { if (e.status === 401) throw e; st.minePending = true; return; } // the own cars still open
  st.minePending = false;
  st.peopleMark = peopleMark(m);
  st.toConfirm = m.toConfirm;
  st.uses = await Promise.all(m.uses.map(async (u) => ({ ...u, card: (await P.openCard(fromB64(u.card), st.privateKey, st.keyRecord.publicKey)) || {} })));
}

/** The highest reading and its date, for the card of who does not see the story. */
function lastDated(car) {
  const readings = readingsOf(car);
  return readings.length ? readings.reduce((a, b) => (b.km > a.km ? b : a)) : null;
}
/** The readings a new one is compared with: the sealed entries, or the card's latest one. */
function readingsOf(car) {
  if (car.use && !car.key) return Number.isInteger(car.use.card.km) ? [{ km: car.use.card.km, date: car.use.card.kmDate || "" }] : [];
  const out = (car.entries || []).filter((e) => e.data && e.sealOk && !e.down).map((e) => ({ km: Number(e.data.km), date: e.data.date }));
  const since = car.details && car.details.since;
  if (since && Number.isFinite(Number(since.km)) && since.date) out.push({ km: Number(since.km), date: since.date });
  return out;
}

/** The owner's side of an open car: who uses it, the entries waiting, and whether the car's key is with the right people. */
async function loadPeople(car) {
  let l;
  try { l = await api("/api/people/list", { tokenId: car.tokenId }); } catch (e) { if (e.status === 401) throw e; car.peopleFailed = true; return; }
  car.people = l.people;
  car.waiting = [];
  const sealed = new Set(car.entries.map((e) => e.data && e.data.pid).filter(Boolean));
  for (const e of l.entries) {
    // Sealed already, but the page closed before saying so to the server: said now, never sealed twice.
    if (sealed.has(e.id)) { api("/api/pending/done", { tokenId: car.tokenId, id: e.id, result: "sealed" }).catch(() => {}); continue; }
    car.waiting.push({ ...e, ...((await P.openPending(fromB64(e.file), st.privateKey, st.keyRecord.publicKey)) || { entry: null }) });
  }
  const day = (e) => (e.entry ? e.entry.date : "9999");
  car.waiting.sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : a.at < b.at ? -1 : 1));
  if (!car.key || !car.details) return;
  if (car.pending === ZERO_ADDRESS) car.access = await P.accessOf(car.wraps, keyHolders(car));
  // Their card follows the details and the mileage, without asking anything.
  const card = P.cardOf(car.details, lastDated(car));
  for (const p of car.people) {
    const old = await P.openCard(fromB64(p.card), st.privateKey, st.keyRecord.publicKey);
    if (JSON.stringify(old) !== JSON.stringify(card)) sendPerson(car, p, p.scope).catch(() => {});
  }
}
/** The public keys that hold the car's key: the owner's and those of who sees the story. */
const keyHolders = (car, people = car.people) => [st.keyRecord.publicKey, ...people.filter((p) => p.scope === "story").map((p) => p.publicKey)];
async function sendPerson(car, p, scope) {
  const card = toB64(await P.sealCard(P.cardOf(car.details, lastDated(car)), [p.publicKey, st.keyRecord.publicKey]));
  return api("/api/people/set", { tokenId: car.tokenId, account: p.account, scope, card });
}

/**
 * A new key for the car, for the owner and `people` who see its story: a new version of the details that also carries
 * (`ring`) the earlier keys when someone else is to read the story. Whoever is left out cannot read what comes next.
 */
async function sealAccess(car, people) {
  busy(t().encrypting);
  const holders = keyHolders(car, people);
  const key = C.newCarKey(), kid = nextKid(car);
  const wraps = [];
  for (const k of holders) wraps.push(await C.wrapFor(k, key));
  const { offeredTo, offeredAt, offeredKm, offerKind, ring, ...details } = car.details; // eslint-disable-line no-unused-vars -- an earlier offer's
  const story = holders.length > 1 ? { ring: Object.fromEntries(Object.entries({ ...car.keyring, [car.kid]: car.key }).map(([k, raw]) => [k, C.b64(raw)])) } : {};
  const rec = await store(await C.encryptFile(key, kid, { ...details, ...story, access: new Date().toISOString() }, wraps));
  await send(IV.encodeFunctionData("updateRecord", [car.tokenId, rec.hash, toUtf8Bytes(rec.ref)]));
}
/** After someone was taken out on the server: the new key, or a plain warning when it was not confirmed. */
async function closeAccess(car, people, done) {
  let msg = { text: done, cls: "ok" };
  if (car.pending === ZERO_ADDRESS) { try { await sealAccess(car, people); } catch { msg = { text: t().accessNotYet, cls: "warn" }; } }
  st.review = null;
  await openCar(car.tokenId);
  if (st.view === "car" && !st.msg) st.msg = msg;
  render();
}
async function fixAccess() {
  st.msg = null;
  try {
    await sealAccess(st.car, st.car.people);
    await openCar(st.car.tokenId);
    if (!st.msg) st.msg = { text: t().accessDone, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

/** The person chosen from the search, checked before the review. */
async function shareCar(form) {
  const tx = t(), p = st.sellChosen, scope = form.scope.value === "own" ? "own" : "story";
  if (!p) return say(tx.choosePerson);
  if (st.car.people.some((x) => getAddress(x.account) === getAddress(p.address))) return say(tx.alreadyUses, "warn");
  try {
    busy(tx.loading);
    const { publicKey } = await api("/api/keys/public", { account: p.address });
    st.busy = null;
    st.review = { type: "share", back: "share", values: { person: { account: getAddress(p.address), publicKey, profile: p }, scope, was: null } };
    st.view = "review";
    render();
  } catch (e) { say(e.status === 404 ? tx.personNoKey : errorText(e)); }
}
function changeScope(p) {
  st.msg = null;
  st.review = { type: "share", back: "car", values: { person: p, scope: p.scope === "story" ? "own" : "story", was: p.scope } };
  st.view = "review";
  render();
}
async function confirmShare() {
  const tx = t(), c = st.car, { person, scope, was } = st.review.values;
  const others = c.people.filter((p) => p.account !== person.account);
  st.msg = null;
  try {
    if (scope === "story") {
      // The key first: refused in the account's window, nothing has changed.
      if (!st.review.sealed) { await sealAccess(c, [...others, { ...person, scope }]); st.review.sealed = true; }
      busy(tx.loading);
      await sendPerson(c, person, scope);
    } else {
      busy(tx.loading);
      await sendPerson(c, person, scope);
      if (was === "story") return await closeAccess(c, others, tx.scopeChanged);
    }
    doneWith("share");
    st.view = "car";
    st.review = null;
    await openCar(c.tokenId);
    if (!st.msg) st.msg = { text: was ? tx.scopeChanged : tx.invited(person.profile.tag), cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}
async function removePerson(p) {
  const tx = t(), c = st.car;
  if (!window.confirm(tx.confirmRemovePerson(p.profile.tag))) return;
  st.msg = null;
  try {
    busy(tx.loading);
    await api("/api/people/remove", { tokenId: c.tokenId, account: p.account });
    const others = c.people.filter((x) => x.account !== p.account);
    if (p.scope === "story") return await closeAccess(c, others, tx.personRemoved(p.profile.tag));
    await openCar(c.tokenId);
    if (!st.msg) st.msg = { text: tx.personRemoved(p.profile.tag), cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

/** A waiting entry, with its photos opened and made again on this device, for the owner to seal or refuse. */
async function reviewWaiting(e) {
  st.msg = null;
  try {
    busy(t().loading);
    const photos = [];
    for (const id of e.photos) {
      const plain = await waitingPhoto(e, id);
      photos.push(await reencode(new Blob([plain], { type: "image/jpeg" })));
    }
    st.busy = null;
    st.review = { type: "waiting", back: "car", values: e.entry, waiting: e, photos };
    st.view = "review";
    render();
  } catch (err) { say(err.status ? errorText(err) : t().waitingUnreadable); }
}
const waitingPhoto = async (e, id) => C.decryptBlob(e.key, e.kid, fromB64((await api("/api/pending/photo/read", { tokenId: st.car.tokenId, id })).data));
async function confirmWaiting() {
  const tx = t(), c = st.car, { waiting: e, values, photos } = st.review;
  st.msg = null;
  try {
    await writeEntry(c.tokenId, c.key, c.kid, { ...values, by: { account: e.author, tag: e.profile.tag }, pid: e.id }, photos);
    // The story says it is sealed: should this answer be lost, the next opening tells the server (loadPeople).
    await api("/api/pending/done", { tokenId: c.tokenId, id: e.id, result: "sealed" }).catch(() => {});
    for (const p of photos) URL.revokeObjectURL(p.url);
    st.view = "car";
    st.review = null;
    await openCar(c.tokenId);
    if (!st.msg) st.msg = { text: tx.saved, cls: "ok" };
    render();
  } catch (err) { say(errorText(err)); }
}
async function refuseWaiting(e) {
  const tx = t(), c = st.car;
  if (!window.confirm(tx.confirmRefuse)) return;
  st.msg = null;
  try {
    busy(tx.loading);
    await api("/api/pending/done", { tokenId: c.tokenId, id: e.id, result: "refused" });
    st.view = "car";
    st.review = null;
    await openCar(c.tokenId);
    if (!st.msg) st.msg = { text: tx.refused, cls: "ok" };
    render();
  } catch (err) { say(errorText(err)); }
}

/** Another owner's car, for who uses it: its story when they were given it, otherwise its card; and their own entries. */
async function openUse(tokenId, view = "car") {
  if (!st.car || st.car.tokenId !== tokenId) { st.statsPeriod = "last12"; st.storyAll = false; }
  busy(t().loading);
  try {
    await loadMine();
    const u = st.uses.find((x) => x.tokenId === tokenId && x.status === "active");
    if (!u) { st.msg = { text: t().noLongerUses, cls: "warn" }; return await loadCars(); }
    let car = null;
    if (u.scope === "story") { car = await readCar(tokenId, true, u.owner); if (!car.key || !car.details) car = null; }
    if (!car) car = { tokenId, details: null, key: null, entries: [], updates: [], keyring: {}, pending: ZERO_ADDRESS, storyMissing: u.scope === "story" };
    car.use = u;
    const sealed = new Set(car.entries.map((e) => e.data && e.data.pid).filter(Boolean));
    car.mine = (await Promise.all(u.entries.map(async (e) => ({ ...e, ...((await P.openPending(fromB64(e.file), st.privateKey, st.keyRecord.publicKey)) || { entry: null }) }))))
      .filter((e) => !(car.key && (e.status === "sealed" || sealed.has(e.id)))).reverse(); // sealed ones are in the story
    st.car = car;
    st.photos = view === "entry" ? [] : st.photos;
    st.view = view;
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}
async function answerInvite(yes) {
  const tx = t(), u = st.invite;
  if (!yes && !window.confirm(tx.confirmDecline)) return;
  st.msg = null;
  try {
    busy(tx.loading);
    if (yes) await api("/api/people/accept", { tokenId: u.tokenId });
    else await api("/api/people/remove", { tokenId: u.tokenId, account: st.account });
    st.invite = null;
    if (yes) await openUse(u.tokenId); else { st.view = "cars"; await loadCars(); }
    if (!st.msg) st.msg = { text: yes ? tx.inviteAccepted : tx.inviteDeclined, cls: "ok" };
    render();
  } catch (e) { say(e.status === 404 ? tx.noLongerUses : errorText(e)); }
}
async function leaveCar() {
  const tx = t();
  if (!window.confirm(tx.confirmLeave)) return;
  st.msg = null;
  try {
    busy(tx.loading);
    await api("/api/people/remove", { tokenId: st.car.tokenId, account: st.account });
    st.view = "cars";
    await loadCars();
    if (!st.msg) st.msg = { text: tx.left, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}
/** Sends an entry to the car's owner: encrypted for them and for this account, never in the public archive from here. */
async function sendToOwner() {
  const tx = t(), u = st.car.use;
  st.msg = null;
  try {
    busy(tx.encrypting);
    if (!u.ownerKey) throw new Error("owner key");
    const s = await P.sealPending(st.review.values, [u.ownerKey, st.keyRecord.publicKey]);
    const ids = [];
    for (const p of st.photos || []) ids.push((await api("/api/pending/photo", { tokenId: u.tokenId, data: toB64(await C.encryptBlob(s.key, s.kid, p.bytes)) })).id);
    busy(tx.sending);
    await api("/api/pending/add", { tokenId: u.tokenId, file: toB64(s.file), photos: ids });
    for (const p of st.photos || []) URL.revokeObjectURL(p.url);
    st.photos = [];
    doneWith("entry");
    st.view = "car";
    st.review = null;
    await openUse(u.tokenId);
    if (!st.msg) st.msg = { text: tx.sentToOwner(u.ownerProfile.tag), cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}
async function withdrawEntry(e) {
  const tx = t(), tokenId = st.car.tokenId;
  if (e.status === "pending" && !window.confirm(tx.confirmWithdraw)) return;
  st.msg = null;
  try {
    busy(tx.loading);
    await api("/api/pending/withdraw", { tokenId, id: e.id }).catch((err) => { if (err.status !== 404) throw err; }); // decided meanwhile: the page shows how
    await openUse(tokenId);
  } catch (err) { say(errorText(err)); }
}

// ------------------------------------------------------------------ writing

/** Stores an encrypted file: { ref, hash }. */
async function store(bytes, purpose = "data") {
  busy(t().storing);
  const r = await api("/api/files", { purpose, data: toB64(bytes) });
  if (r.keccak256 !== C.fileHash(bytes)) throw new Error("fingerprint");
  return { ref: r.uri, hash: r.keccak256 };
}

/** Sends a call to the vehicle registry from the account and waits for it to be sealed. */
async function send(data) {
  if (!st.provider) st.provider = await findAccount();
  if (!st.provider) throw new Error(t().noAccount);
  busy(t().confirmAccount);
  // A page opened with an earlier session (the cookie) has not asked the account yet: the account sends only for a
  // page that asked eth_requestAccounts, and only for the account signed in here.
  if (!st.connected) {
    const [account] = await st.provider.request({ method: "eth_requestAccounts" });
    if (!account || getAddress(account) !== st.account) throw new Error(t().otherAccount);
    st.connected = true;
  }
  const hash = await st.provider.request({ method: "eth_sendTransaction", params: [{ from: st.account, to: CONFIG.vehicleRegistry, data, value: "0x0" }] });
  busy(t().sealing);
  for (let i = 0; i < 120; i++) {
    const receipt = await reader.getTransactionReceipt(hash).catch(() => null);
    if (receipt) { if (receipt.status !== 1) throw new Error("reverted"); return receipt; }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error("timeout");
}

/** The car form, checked, then the review: nothing is stored or sent before "Confirm and seal". */
async function addCar(form) {
  const tx = t();
  const vin = form.vin.value.toUpperCase().replace(/[\s.-]/g, "");
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return say(tx.badVin);
  const make = form.make.value.trim(), model = form.model.value.trim();
  if (!make || !model) return say(tx.needMake);
  const registered = form.registered.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(registered) || registered < "1900-01-01" || Date.parse(registered) > Date.now() + 86400000) return say(tx.badRegistered);
  const year = Number(registered.slice(0, 4));
  const km = Number(form.km.value);
  if (!Number.isInteger(km) || km < 0 || km > 5000000) return say(tx.badKm);
  const sn = readSince(form, registered);
  if (sn.error) return say(sn.error);
  if (sn.since.km > km) return say(tx.kmBelowPurchase);
  // The car's anonymous code now, so the review can say whether the car is already in the logbook or already
  // certified (then it cannot be added: it is received from whoever holds it).
  let vehicleId, certified = false;
  try {
    busy(tx.loading);
    ({ vehicleId } = await api("/api/vehicle-id", { vin }));
    certified = (await vehicles().verifiedTokenOf(vehicleId)) !== ZERO32;
    st.busy = null;
  } catch (e) { return say(errorText(e)); }
  const duplicate = st.cars.some((c) => c.vehicleId === vehicleId);
  st.review = { type: "car", back: "add", values: { vin, vehicleId, make, model, trim: form.trim.value.trim(), year, registered, plate: form.plate.value.trim().toUpperCase(), km, since: sn.since }, vinWarning: vinCheck(vin) === "mismatch", duplicate, certified };
  st.view = "review";
  render();
}

/** A new version of the car's details: the same key and holders, the VIN unchanged (it is the car). */
function editDetails(form) {
  const tx = t();
  const old = st.car.details;
  const make = form.make.value.trim(), model = form.model.value.trim();
  if (!make || !model) return say(tx.needMake);
  const registered = form.registered.value;
  if (registered && (!/^\d{4}-\d{2}-\d{2}$/.test(registered) || registered < "1900-01-01" || Date.parse(registered) > Date.now() + 86400000)) return say(tx.badRegistered);
  const { offeredTo, offeredAt, offeredKm, offerKind, ring, received, ...base } = old; // eslint-disable-line no-unused-vars
  const next = { ...base, make, model, trim: form.trim.value.trim(), plate: form.plate.value.trim().toUpperCase() };
  if (registered) { next.registered = registered; next.year = Number(registered.slice(0, 4)); }
  if (form.how && form.how.value) {
    const sn = readSince(form, next.registered || null);
    if (sn.error) return say(sn.error);
    if (sn.since.how === "new" && !next.registered) return say(tx.badRegistered);
    next.since = sn.since;
  }
  const fields = ["make", "model", "trim", "registered", "plate"];
  const changes = fields.filter((f) => String(old[f] || "") !== String(next[f] || "")).map((f) => [f, old[f] || "", next[f] || ""]);
  if (JSON.stringify(old.since || null) !== JSON.stringify(next.since || null)) changes.push(["since", sinceText(old.since), sinceText(next.since)]);
  if (old.received) next.received = old.received;
  if (!changes.length) return say(tx.noChanges, "warn");
  st.review = { type: "details", back: "editCar", values: next, changes };
  st.view = "review";
  render();
}

async function confirmDetails() {
  const tx = t();
  st.msg = null;
  try {
    busy(tx.encrypting);
    const details = { ...st.review.values, updated: new Date().toISOString() };
    const file = await C.encryptFile(st.car.key, st.car.kid, details, st.car.wraps);
    const rec = await store(file);
    await send(IV.encodeFunctionData("updateRecord", [st.car.tokenId, rec.hash, toUtf8Bytes(rec.ref)]));
    doneWith("editCar");
    st.view = "car";
    st.review = null;
    await openCar(st.car.tokenId);
    if (!st.msg) st.msg = { text: tx.saved, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

/** Finding who receives the car by name (LUKSO's profile index, through CarTrace's server). */
async function searchBuyer(form) {
  const tx = t();
  const q = form.q.value.trim();
  if (q.length < 2) return say(tx.searchShort);
  st.sellChosen = null;
  try {
    busy(tx.searching);
    st.sellResults = (await api("/api/profiles/search", { q })).profiles;
    st.busy = null;
    if (!st.sellResults.length) st.msg = { text: tx.searchNone, cls: "warn" };
    render();
  } catch (e) { say(e.body && e.body.error === "profiles_unavailable" ? tx.searchUnavailable : errorText(e)); }
}

/** The offer, checked before the review: the chosen account and its public key (its logbook key). */
async function sellCar(form) {
  const tx = t();
  const p = st.sellChosen;
  if (!p) return say(tx.chooseBuyer);
  let publicKey;
  try {
    busy(tx.loading);
    ({ publicKey } = await api("/api/keys/public", { account: p.address }));
    st.busy = null;
  } catch (e) { return say(e.status === 404 ? tx.buyerNoKey : errorText(e)); }
  const withEntries = st.sellMove || form.withEntries.value !== "no";
  st.review = { type: "sell", back: "sell", values: { buyer: p.address, profile: p, publicKey, withEntries, move: st.sellMove } };
  st.view = "review";
  render();
}

/**
 * A new version of the details under a new key, for the buyer too, then the offer. With the entries, that version also
 * carries (`ring`) every key this owner holds: the story may span several, one per owner and per account. Until the
 * buyer accepts, the car stays here and the offer can be cancelled.
 * A move to another account of the same owner always goes with the entries; `movedFrom` names their earlier accounts.
 */
async function confirmSell() {
  const tx = t();
  const { buyer, publicKey, withEntries, move } = st.review.values;
  const c = st.car;
  st.msg = null;
  try {
    // The details for the buyer are sealed once: if the offer was refused (an access computer, a closed window),
    // trying again sends the offer only.
    if (!st.review.detailsSealed) {
    busy(tx.encrypting);
    const key = C.newCarKey(), kid = nextKid(c);
    const keys = [await C.wrapFor(st.keyRecord.publicKey, key), await C.wrapFor(publicKey, key)];
    // The latest reading goes with the offer: the buyer starts from it even without the entries.
    const offeredKm = lastReading(c);
    const { offerKind, ring, access, ...current } = c.details; // eslint-disable-line no-unused-vars -- an earlier offer's, cancelled; who used the car
    if (current.movedFrom) current.movedFrom = current.movedFrom.filter((a) => a !== st.account);
    const story = withEntries ? { ring: Object.fromEntries(Object.entries({ ...c.keyring, [c.kid]: c.key }).map(([k, raw]) => [k, C.b64(raw)])) } : {};
    const moving = move ? { offerKind: "move", movedFrom: [...(current.movedFrom || []), st.account] } : {};
    const file = await C.encryptFile(key, kid, { ...current, offeredTo: buyer, offeredAt: new Date().toISOString(), ...(offeredKm !== null ? { offeredKm } : {}), ...story, ...moving }, keys);
    const rec = await store(file);
    await send(IV.encodeFunctionData("updateRecord", [c.tokenId, rec.hash, toUtf8Bytes(rec.ref)]));
    st.review.detailsSealed = true;
    }
    await send(IV.encodeFunctionData("offerTransfer", [c.tokenId, buyer]));
    doneWith("sell");
    st.view = "car";
    st.review = null;
    await openCar(c.tokenId);
    if (!st.msg) st.msg = { text: move ? tx.moveSent : tx.offerSent, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

/** The name of a car's next key: after every name its files use (car:1, car:2…), readable or not. */
function nextKid(car) {
  const names = [...(car.kids || []), ...Object.keys(car.keyring || {})];
  return `car:${Math.max(0, ...names.map((k) => Number((/^car:(\d+)$/.exec(k) || [])[1] || 0))) + 1}`;
}

/** The car's latest known mileage: its highest sealed reading, or the km of how it came to its owner. */
function lastReading(car) {
  const kms = (car.entries || []).filter((e) => e.data && e.sealOk && !e.down && !e.beforeRegistration).map((e) => Number(e.data.km)).filter(Number.isFinite);
  const d = car.details || {};
  if (d.since && Number.isFinite(Number(d.since.km))) kms.push(Number(d.since.km));
  if (Number.isFinite(Number(d.offeredKm))) kms.push(Number(d.offeredKm));
  return kms.length ? Math.max(...kms) : null;
}

/** A car offered to this account, read in full (its story, when handed over) before receiving it. */
async function openReceive(tokenId) {
  st.msg = null;
  busy(t().loading);
  try {
    st.receiving = await readCar(tokenId, true);
    st.view = "receive";
    st.busy = null;
    render();
  } catch (e) { say(errorText(e)); }
}

async function cancelOffer() {
  const tx = t();
  if (!window.confirm(tx.confirmCancelOffer)) return;
  st.msg = null;
  try {
    await send(IV.encodeFunctionData("cancelTransferOffer", [st.car.tokenId]));
    await openCar(st.car.tokenId);
    if (!st.msg) st.msg = { text: tx.offerCancelled, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

/**
 * Receiving a car offered to this account: the acceptance, then the details written again with this owner's key
 * alone (the seller's access ends with the handover).
 */
async function receiveCar(form) {
  const tx = t();
  const c = st.receiving;
  // For the new owner the car is a used one from the handover: its date and the km then (not below the latest
  // sealed reading), where their own distances and cost per km start.
  const d = c.details || {};
  const known = lastReading(c);
  const move = d.offerKind === "move"; // the same owner: how the car came to them does not change
  const date = move ? null : form.handoverDate.value;
  const km = move ? null : Number(form.handoverKm.value);
  if (!move) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Date.parse(date) > Date.now() + 86400000 || (d.registered && date < d.registered)) return say(tx.badHandoverDate);
    if (form.handoverKm.value === "" || !Number.isInteger(km) || km < 0 || km > 5000000) return say(tx.badKm);
    if (known !== null && km < known) return say(tx.handoverKmLow(tx.lastKm(known)));
  }
  st.msg = null;
  try {
    // Accepted once: if the details then fail (a refusal, the line), trying again writes only them.
    if (!c.accepted) { await send(IV.encodeFunctionData("acceptTransfer", [c.tokenId])); c.accepted = true; }
    busy(tx.encrypting);
    const { offeredTo, offeredAt, offeredKm, offerKind, ring, access, moved, movedFrom, ...kept } = d; // eslint-disable-line no-unused-vars
    const now = new Date().toISOString();
    const came = move ? { moved: now, movedFrom } : { since: { how: "used", date, km }, received: now };
    // A new key, for the new owner alone: whoever offered the car keeps the keys of what was written before (they
    // had them), never the one of what comes next. The earlier keys stay readable through the earlier versions.
    const key = C.newCarKey();
    const file = await C.encryptFile(key, nextKid(c), { ...kept, ...came }, [await C.wrapFor(st.keyRecord.publicKey, key)]);
    const rec = await store(file);
    await send(IV.encodeFunctionData("updateRecord", [c.tokenId, rec.hash, toUtf8Bytes(rec.ref)]));
    st.receiving = null;
    doneWith("receive");
    st.view = "cars";
    await loadCars();
    if (!st.msg) st.msg = { text: move ? tx.movedDone : tx.received, cls: "ok" };
    render();
  } catch (e) { say(errorText(e)); }
}

async function confirmCar() {
  const tx = t();
  const v = st.review.values;
  st.msg = null;
  try {
    busy(tx.encrypting);
    const vehicleId = v.vehicleId;
    const key = C.newCarKey();
    const details = { v: 1, vin: v.vin, make: v.make, model: v.model, trim: v.trim, year: v.year, registered: v.registered, plate: v.plate, since: v.since, created: new Date().toISOString() };
    const file = await C.encryptFile(key, "car:1", details, [await C.wrapFor(st.keyRecord.publicKey, key)]);
    const rec = await store(file);
    const receipt = await send(IV.encodeFunctionData("mint", [vehicleId, rec.hash, toUtf8Bytes(rec.ref)]));
    // The new car: from its VehicleMinted event. Then the starting mileage, as the logbook's first entry.
    const minted = receipt.logs.map((l) => { try { return l.address.toLowerCase() === CONFIG.vehicleRegistry.toLowerCase() ? IV.parseLog(l) : null; } catch { return null; } }).find((x) => x && x.name === "VehicleMinted");
    if (!minted) throw new Error("no car in the receipt");
    await writeEntry(minted.args.tokenId, key, "car:1", { kind: "start", date: new Date().toISOString().slice(0, 10), km: v.km });
    doneWith("add");
    st.view = "cars"; // the review leaves the screen before it leaves the memory
    st.review = null;
    await loadCars();
    if (!st.msg) st.msg = { text: tx.saved, cls: "ok" }; // once the new data is on the screen (a loading error stays)
    render();
  } catch (e) { say(errorText(e)); }
}

const MAX_PHOTOS = 3;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO32 = "0x" + "0".repeat(64);

/** A photo re-encoded on the device: JPEG at most 1600 px, without its metadata (position, camera, date). */
async function reencode(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), hh = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = hh;
  canvas.getContext("2d").drawImage(bmp, 0, 0, w, hh);
  bmp.close && bmp.close();
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.82));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, w, h: hh, url: URL.createObjectURL(blob) };
}

async function addPhotos(input) {
  const tx = t();
  const files = [...input.files];
  input.value = "";
  st.photos = st.photos || [];
  for (const f of files) {
    if (st.photos.length >= MAX_PHOTOS) { say(tx.maxPhotos(MAX_PHOTOS), "warn"); break; }
    if (!/^image\//.test(f.type)) { say(tx.notAPhoto, "warn"); continue; }
    try { st.photos.push(await reencode(f)); } catch { say(tx.notAPhoto, "warn"); }
  }
  render();
}
function removePhoto(i) { const [p] = st.photos.splice(i, 1); if (p) URL.revokeObjectURL(p.url); render(); }

async function writeEntry(tokenId, key, kid, entry, photos = []) {
  busy(t().encrypting);
  // The photos first: each encrypted with the car key and stored; the entry lists them.
  if (photos.length) {
    entry.photos = [];
    for (const p of photos) {
      const rec = await store(await C.encryptBlob(key, kid, p.bytes), "file");
      entry.photos.push({ ref: rec.ref, hash: rec.hash, type: "image/jpeg", w: p.w, h: p.h });
    }
    busy(t().encrypting);
  }
  const salt = C.newSalt();
  const file = await C.encryptFile(key, kid, { v: 1, ...entry, salt });
  const rec = await store(file);
  await send(IV.encodeFunctionData("logEntry", [tokenId, C.kmCommitment(entry.km, salt), rec.hash, toUtf8Bytes(rec.ref)]));
}

function addEntry(form) {
  const tx = t();
  const km = Number(form.km.value);
  if (!Number.isInteger(km) || km < 0 || km > 5000000) return say(tx.badKm);
  const date = form.date.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Date.parse(date) > Date.now() + 86400000) return say(tx.badDate);
  const num = (text) => (text.trim() ? Number(text.trim().replace(",", ".")) : null);
  const cost = num(form.cost.value);
  if (cost !== null && !(cost >= 0 && cost < 1e7)) return say(tx.badCost);
  const litres = num(form.litres.value);
  if (litres !== null && !(litres > 0 && litres < 1000)) return say(tx.badLitres);
  const entry = { kind: form.kind.value, date, km, note: form.note.value.trim().slice(0, 1000) };
  if (cost !== null) entry.costCents = Math.round(cost * 100);
  if (litres !== null && entry.kind === "fuel") entry.litres = Math.round(litres * 100) / 100;
  st.review = { type: "entry", back: "entry", values: entry };
  st.view = "review";
  render();
}

async function confirmEntry() {
  const tx = t();
  if (st.car.use) return sendToOwner();
  st.msg = null;
  try {
    await writeEntry(st.car.tokenId, st.car.key, st.car.kid, st.review.values, st.photos || []);
    for (const p of st.photos || []) URL.revokeObjectURL(p.url);
    st.photos = [];
    doneWith("entry");
    st.view = "car";
    st.review = null;
    await openCar(st.car.tokenId);
    if (!st.msg) st.msg = { text: tx.saved, cls: "ok" }; // once the new data is on the screen (a loading error stays)
    render();
  } catch (e) { say(errorText(e)); }
}

// ------------------------------------------------------------------ views

// Each submission starts by taking the previous message away.
const form = (onsubmit, ...children) => h("form", { onsubmit: (e) => { e.preventDefault(); st.msg = null; onsubmit(e.target); }, autocomplete: "off" }, ...children);
/** "Keep the logbook open on this device for 12 hours", ticked unless the owner said no before. */
const keepBox = () => h("label", { class: "radio" }, h("input", { type: "checkbox", name: "keep", checked: true }), h("span", {}, h("b", {}, t().keepOpen(device.KEEP_HOURS)), h("small", {}, t().keepOpenHint)));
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
      passwordField(tx.password, "password", "new-password"),
      passwordField(tx.password2, "password2", "new-password"),
      keepBox(),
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
    form(unlock, passwordField(tx.password.replace(/ \(.*\)$/, ""), "password", "current-password"), keepBox(), submit(tx.unlock)),
    btn(tx.lostPassword, () => { st.msg = null; st.view = "recover"; render(); }, "link"));
}

function viewRecover() {
  const tx = t();
  return h("section", { class: "panel" }, h("h2", {}, tx.unlockTitle), h("p", { class: "dim" }, tx.recoveryLead),
    form(recover,
      h("label", {}, tx.recoveryWords, h("textarea", { name: "words", rows: "4", autocapitalize: "none", spellcheck: "false", required: true })),
      passwordField(tx.newPassword, "password", "new-password"),
      keepBox(),
      submit(tx.restore)),
    btn(tx.back, () => { st.msg = null; st.view = "unlock"; render(); }, "link"));
}

function statusTag(car) {
  const tx = t();
  if (car.status === 2) return h("span", { class: "tag off" }, tx.replaced);
  if (car.status === 3) return h("span", { class: "tag warn" }, tx.disputed);
  if (car.issuerRole) return h("span", { class: "tag ok" }, tx.certified);
  return h("span", { class: "tag" }, originText(car));
}
/** Who added the car: this account, another one of the same owner (it then moved here), or an earlier owner. */
function originText(car) {
  const tx = t();
  return { own: tx.ownCar, moved: tx.ownCarMoved, other: tx.privateCar }[P.addedBy(car.issuer, car.details, st.account)];
}
const carName = (car) => (car.details ? [car.details.make, car.details.model, car.details.trim].filter(Boolean).join(" ") : t().unreadable);

/** A car of a list: its name opens it, the button below starts a new entry on it. */
const carCard = (id, open, entry, cls, ...inside) => h("li", { class: "car-card" + cls },
  h("button", { type: "button", class: "car", onclick: open }, inside, h("span", { class: "go", "aria-hidden": "true" }, "›")),
  entry ? newEntryBtn(entry, id) : null);
function viewCars() {
  const tx = t();
  const max = st.me && st.me.carLimit;
  return h("section", {},
    h("div", { class: "row" }, h("h2", {}, tx.myCars), refreshBtn()),
    st.cars.length
      ? h("ul", { class: "cars" }, st.cars.map((c) => carCard("car-" + c.tokenId, () => openCar(c.tokenId), c.key ? () => { st.msg = null; openCar(c.tokenId, "entry"); } : null, "",
          h("span", { class: "car-name", id: "car-" + c.tokenId }, carName(c)),
          h("span", { class: "car-sub" }, c.details ? [c.details.year, c.details.plate].filter(Boolean).join(" · ") : ""),
          h("span", { class: "tags" }, st.toConfirm[c.tokenId] ? h("span", { class: "tag warn" }, tx.waitingCount(st.toConfirm[c.tokenId])) : null, statusTag(c)))))
      : h("p", { class: "empty" }, tx.noCars),
    btn(tx.addCar, () => { st.msg = null; st.view = "add"; render(); }, (st.cars.length ? "ghost" : "primary") + " wide"),
    (st.offered || []).length ? h("div", { class: "offered" }, h("h3", {}, tx.offeredToYou),
      h("ul", { class: "cars" }, st.offered.map((c) => h("li", {}, h("button", { type: "button", class: "car offer", onclick: () => openReceive(c.tokenId) },
        h("span", { class: "car-name" }, carName(c)), h("span", { class: "car-sub" }, tx.offeredHint), statusTag(c)))))) : null,
    viewUses(),
    st.myProfile ? h("div", { class: "my-name" }, h("span", { class: "dim small" }, tx.yourName), profileChip(st.myProfile, h("small", {}, tx.yourNameHint))) : null,
    h("p", { class: "dim small" }, tx.carsCount(st.cars.length, max)));
}

const useName = (u) => [u.card.make, u.card.model, u.card.trim].filter(Boolean).join(" ") || t().aCar;
/** In the list: the invitations to answer, then the cars used, apart from one's own. */
function viewUses() {
  const tx = t();
  const invites = st.uses.filter((u) => u.status === "invited"), active = st.uses.filter((u) => u.status === "active");
  const one = (u, cls, onclick, sub) => h("li", {}, h("button", { type: "button", class: "car" + cls, onclick },
    h("span", { class: "car-name" }, useName(u)), h("span", { class: "car-sub" }, [u.card.plate, tx.carOf(u.ownerProfile.tag)].filter(Boolean).join(" · ")), sub));
  return [
    invites.length ? h("div", { class: "offered" }, h("h3", {}, tx.invites), h("ul", { class: "cars" }, invites.map((u) => one(u, " offer", () => { st.msg = null; st.invite = u; st.view = "invite"; render(); }, h("span", { class: "tag" }, tx.inviteHint))))) : null,
    active.length ? h("div", { class: "offered used" }, h("h3", {}, tx.carsYouUse), h("ul", { class: "cars" }, active.map((u) => {
      const n = u.entries.filter((e) => e.status === "pending").length, id = "use-" + u.tokenId;
      return carCard(id, () => { st.msg = null; openUse(u.tokenId); }, () => { st.msg = null; openUse(u.tokenId, "entry"); }, "",
        h("span", { class: "car-name", id }, useName(u)), h("span", { class: "car-sub" }, [u.card.plate, tx.carOf(u.ownerProfile.tag)].filter(Boolean).join(" · ")),
        n ? h("span", { class: "tag warn" }, tx.yoursWaiting(n)) : null);
    }))) : null,
    st.minePending ? h("p", { class: "dim small" }, tx.usesUnavailable) : null];
}

function viewInvite() {
  const tx = t(), u = st.invite;
  if (!u) return viewCars();
  return h("section", { class: "panel review" }, h("h2", {}, tx.inviteTitle),
    h("p", {}, h("b", {}, useName(u)), u.card.plate ? ` · ${u.card.plate}` : ""),
    h("p", { class: "dim small" }, tx.owner), h("div", { class: "chosen" }, profileChip(u.ownerProfile, h("small", { class: "mono" }, u.owner))),
    h("p", {}, u.scope === "story" ? tx.inviteStory : tx.inviteOwn), h("p", { class: "dim" }, tx.inviteCannot),
    h("div", { class: "actions" }, btn(tx.accept, () => answerInvite(true), "primary"), btn(tx.decline, () => answerInvite(false), "ghost")),
    btn(tx.back, () => { st.msg = null; st.invite = null; st.view = "cars"; render(); }, "link"));
}

/** A waiting entry's values in a few lines, and its photos (opened by loadPhotos). */
function entryLines(e) {
  const tx = t(), v = e.entry;
  if (!v) return h("p", { class: "warn small" }, tx.waitingUnreadable);
  return [h("div", { class: "entry-head" }, h("b", {}, tx.kinds[v.kind]), h("span", { class: "dim" }, fmtDate(v.date))),
    h("div", { class: "entry-km" }, tx.lastKm(v.km)),
    v.costCents !== undefined || v.litres !== undefined ? h("div", { class: "dim small" }, [v.costCents !== undefined ? tx.money(v.costCents) : null, v.litres !== undefined ? `${tx.num(v.litres, 2)} l` : null].filter(Boolean).join(" · ")) : null,
    v.note ? h("p", { class: "note" }, v.note) : null,
    e.photos.length ? h("div", { class: "thumbs" }, e.photos.map((id) => h("img", { alt: "", class: "thumb", "data-waiting": id, "data-entry": e.id, onclick: (ev) => { if (ev.target.src) { st.lightbox = ev.target.src; render(); } } }))) : null];
}

/** On the owner's page of a car: the key to renew, the entries to confirm, who uses it. */
/** What asks for the owner's attention: who can read the car and should not (or the other way round), and the entries to confirm. */
function viewToConfirm(c) {
  const tx = t();
  if (c.peopleFailed || !c.people || !c.key || !c.details) return null;
  return [
    c.access && (c.access.extra || c.access.missing) ? h("div", { class: "pending" }, h("p", {}, c.access.extra ? tx.accessExtra : tx.accessMissing), btn(tx.accessFix, fixAccess, "ghost small")) : null,
    c.waiting.length ? h("section", { class: "waiting" }, h("h3", {}, tx.waitingTitle(c.waiting.length)),
      h("ul", { class: "entries" }, c.waiting.map((e) => h("li", {}, h("span", { class: "tag" }, tx.addedBy(e.profile.tag)), entryLines(e),
        h("div", { class: "row-actions" }, e.entry ? btn(tx.checkIt, () => reviewWaiting(e), "primary small") : null, btn(tx.refuse, () => refuseWaiting(e), "ghost small")))))) : null];
}
function viewPeople(c) {
  const tx = t();
  if (c.peopleFailed) return h("p", { class: "dim small" }, tx.peopleUnavailable);
  if (!c.people || !c.key || !c.details) return null;
  const offered = c.pending !== ZERO_ADDRESS;
  return [
    c.people.length ? h("section", { class: "users" }, h("h3", { class: "part" }, tx.peopleTitle),
      h("ul", { class: "people" }, c.people.map((p) => h("li", { class: "person-row" }, profileChip(p.profile, h("small", {}, [p.scope === "story" ? tx.scopeStory : tx.scopeOwn, p.status === "invited" ? tx.notAccepted : null].filter(Boolean).join(" · "))),
        h("div", { class: "row-actions" }, offered ? null : btn(p.scope === "story" ? tx.toOwn : tx.toStory, () => changeScope(p), "ghost small"), btn(tx.removePerson, () => removePerson(p), "ghost small")))))) : null];
}

function viewShare() {
  const tx = t();
  const results = st.sellResults || [], today = st.sellChosen;
  return h("section", { class: "panel" }, h("h2", {}, tx.shareTitle), h("p", { class: "dim" }, carName(st.car)), h("p", { class: "dim" }, tx.shareLead),
    form(searchBuyer, h("label", {}, tx.searchPerson, h("div", { class: "search" }, h("input", { type: "search", name: "q", placeholder: tx.searchPlaceholder, autocapitalize: "none", spellcheck: "false", required: true }), h("button", { type: "submit", class: "small", disabled: st.busy ? true : null }, tx.search)), h("span", { class: "hint" }, tx.searchPersonHint))),
    results.length ? h("ul", { class: "people" }, results.map((p) => h("li", {},
      h("button", { type: "button", class: "person" + (today && today.address === p.address ? " chosen" : ""), disabled: p.canReceive ? null : true, onclick: () => { st.sellChosen = p; st.msg = null; render(); } },
        profileChip(p, h("small", {}, p.you ? tx.thisIsYou : p.canReceive ? tx.hasLogbook : tx.cannotReceive)))))) : null,
    form(shareCar,
      h("fieldset", { class: "choice" }, h("legend", {}, tx.whatTheySee),
        h("label", { class: "radio" }, h("input", { type: "radio", name: "scope", value: "story", checked: true }), h("span", {}, h("b", {}, tx.scopeStory), h("small", {}, tx.scopeStoryHint))),
        h("label", { class: "radio" }, h("input", { type: "radio", name: "scope", value: "own" }), h("span", {}, h("b", {}, tx.scopeOwn), h("small", {}, tx.scopeOwnHint)))),
      h("button", { type: "submit", class: "primary", disabled: st.busy || !st.sellChosen ? true : null }, st.sellChosen ? tx.reviewShareTo(st.sellChosen.tag) : tx.choosePersonFirst)),
    btn(tx.back, () => { st.msg = null; st.view = "car"; render(); }, "link"));
}

function viewReviewShare(r) {
  const tx = t(), { person, scope, was } = r.values;
  const confirms = scope === "story" || was === "story" ? 1 : 0;
  return h("section", { class: "panel review" }, h("h2", {}, was ? tx.reviewScopeTitle : tx.reviewShareTitle), h("p", { class: "dim" }, carName(st.car)),
    h("div", { class: "chosen" }, profileChip(person.profile, h("small", { class: "mono" }, person.account))),
    h("dl", { class: "details" }, h("dt", {}, tx.whatTheySee), h("dd", {}, scope === "story" ? tx.scopeStory : tx.scopeOwn)),
    h("p", { class: scope === "story" ? "forever" : "dim" }, scope === "story" ? tx.shareStoryNote : was ? tx.scopeToOwnNote : tx.shareOwnNote),
    h("p", { class: "dim" }, tx.shareRules),
    confirms ? [h("h3", { class: "sub" }, tx.reviewPublic), h("p", { class: "dim" }, tx.publicDetails)] : null,
    h("p", { class: "dim small" }, confirms ? tx.reviewConfirms(1) : tx.noConfirms),
    h("div", { class: "actions" }, btn(was ? tx.confirmScope : tx.shareIt, confirmShare, "primary"), btn(was ? tx.back : tx.edit, () => { st.msg = null; st.view = r.back; render(); }, "ghost")));
}

/** On the page of a car one uses: whose it is, one's own entries with their state, and leaving. */
function viewMine(c) {
  const tx = t(), u = c.use;
  const tag = { pending: ["warn", tx.statePending], sealed: ["ok", tx.stateSealed], refused: ["off", tx.stateRefused] };
  if (c.key && !c.mine.length) return null; // nothing waiting: the story below has the rest
  return h("section", { class: "waiting" },
    h("h3", {}, c.key ? tx.mineWaiting : tx.mineTitle),
    c.mine.length ? h("ul", { class: "entries" }, c.mine.map((e) => h("li", {}, h("span", { class: "tag " + tag[e.status][0] }, tag[e.status][1]), entryLines(e),
      e.status === "sealed" ? null : h("div", { class: "row-actions" }, btn(e.status === "pending" ? tx.withdraw : tx.clearIt, () => withdrawEntry(e), "ghost small")))))
      : h("p", { class: "empty" }, tx.mineNone(u.ownerProfile.tag)));
}
/** The car of who sees only their own entries (or whose story is not ready). */
function viewUse() {
  const tx = t(), c = st.car, d = c.use.card;
  return h("section", { class: "car-page" }, carHead(c, useName(c.use), d.plate, d.km),
    c.storyMissing ? h("p", { class: "warn small" }, tx.storyMissing) : null,
    viewMine(c), btn(tx.leave, leaveCar, "ghost wide leave"), entryBar());
}
/** The top of a car's page: its name, plate and latest km; whose it is, for who uses it; the way to "Manage the car". */
function carHead(c, name, plate, km) {
  const tx = t(), owner = c.use ? c.use.ownerProfile.tag : null;
  return [
    h("div", { class: "row" }, btn("← " + tx.backToCars, () => { st.msg = null; st.view = "cars"; loadCars(); }, "link"),
      h("div", { class: "head-actions" }, c.key && c.details && !owner ? btn(tx.manageShort, () => { document.getElementById("manage").scrollIntoView({ behavior: "smooth" }); }, "link") : null, refreshBtn())),
    h("h2", { class: "car-title" }, name),
    h("p", { class: "car-facts" }, [plate, Number.isInteger(km) ? tx.lastKm(km) : null].filter(Boolean).join(" · ")),
    owner ? h("p", { class: "dim small" }, h("span", { class: "tag" }, tx.carOf(owner)), " ", tx.useLead(owner)) : c.status === 2 || c.status === 3 || c.issuerRole ? h("p", {}, statusTag(c)) : null];
}
/** The rare acts, together at the end of the page; selling apart from the others. */
function viewManage(c) {
  const tx = t();
  const go = (view, extra) => () => { st.msg = null; st.sellResults = []; st.sellChosen = null; if (extra) extra(); st.view = view; render(); };
  const row = (label, hint, onclick) => h("button", { type: "button", class: "manage-row", disabled: st.busy ? true : null, onclick }, h("span", {}, h("b", {}, label), h("small", {}, hint)), h("span", { class: "go", "aria-hidden": "true" }, "›"));
  const free = c.pending === ZERO_ADDRESS;
  return h("section", { class: "manage", id: "manage" }, h("h3", {}, tx.manage),
    h("div", { class: "manage-box" },
      row(tx.editDetails, tx.editDetailsHint, go("editCar")),
      free && c.people ? row(tx.share, tx.shareHint, go("share", () => { delete st.drafts.share; })) : null,
      free ? row(tx.move, tx.moveHint, go("sell", () => { st.sellMove = true; delete st.drafts.sell; })) : null),
    free ? h("div", { class: "manage-box" }, row(tx.sell, tx.sellHint, go("sell", () => { st.sellMove = false; delete st.drafts.sell; }))) : null);
}

/**
 * How the car came to its owner (details.since): new (0 km at the registration) or used (the purchase's date and
 * km). The purchase's fields appear when "used" is chosen; the choice comes from the form on screen (its draft).
 * Not "required" in the page: a missing choice is said in words, like the other fields' mistakes.
 */
function sinceFields(since) {
  const tx = t();
  const d = st.drafts[st.view] || {};
  const how = d.how || (since && since.how) || "";
  const today = new Date().toISOString().slice(0, 10);
  return [
    h("fieldset", { class: "choice" }, h("legend", {}, tx.sinceTitle),
      h("label", { class: "radio" }, h("input", { type: "radio", name: "how", value: "new", checked: how === "new" ? true : null, onchange: () => render() }), h("span", {}, h("b", {}, tx.sinceNew), h("small", {}, tx.sinceNewHint))),
      h("label", { class: "radio" }, h("input", { type: "radio", name: "how", value: "used", checked: how === "used" ? true : null, onchange: () => render() }), h("span", {}, h("b", {}, tx.sinceUsed), h("small", {}, tx.sinceUsedHint)))),
    how === "used" ? h("div", { class: "grid2" },
      field(tx.purchased, { type: "date", name: "purchased", min: "1900-01-01", max: today, value: (since && since.how === "used" && since.date) || "", required: true }),
      field(tx.purchaseKm, { type: "number", name: "purchaseKm", min: "0", inputmode: "numeric", value: since && since.how === "used" ? String(since.km) : "", required: true })) : null,
  ];
}

/** The form's "how": { how, date, km } or an error's words. */
function readSince(form, registered) {
  const tx = t();
  const how = form.how && form.how.value;
  if (how === "new") return { since: { how: "new", date: registered, km: 0 } };
  if (how !== "used") return { error: tx.sinceMissing };
  const date = form.purchased.value;
  const km = Number(form.purchaseKm.value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Date.parse(date) > Date.now() + 86400000 || (registered && date < registered)) return { error: tx.badPurchased };
  if (form.purchaseKm.value === "" || !Number.isInteger(km) || km < 0 || km > 5000000) return { error: tx.badKm };
  return { since: { how: "used", date, km } };
}

/** "New" or "Used since 1 Jun 2024, at 45,000 km". */
function sinceText(since) {
  const tx = t();
  if (!since) return "";
  return since.how === "new" ? tx.sinceNew : tx.sinceUsedText(fmtDate(since.date), tx.lastKm(Number(since.km)));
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
        field(tx.registered, { type: "date", name: "registered", min: "1900-01-01", max: new Date().toISOString().slice(0, 10), required: true }),
        field(tx.plate, { type: "text", name: "plate", maxlength: "12", autocapitalize: "characters" }, tx.plateHint),
        field(tx.startKm, { type: "number", name: "km", min: "0", inputmode: "numeric", required: true }, tx.startKmHint)),
      sinceFields(null),
      submit(tx.save)),
    btn(tx.back, () => { st.msg = null; st.view = "cars"; render(); }, "link"));
}

function viewCar() {
  const tx = t();
  const c = st.car;
  if (c.use && !c.key) return viewUse();
  const d = c.details || {};
  const rows = [[tx.vin.replace(/ \(.*\)$/, ""), d.vin], [tx.plate.replace(/ \(.*\)$/, ""), d.plate], d.registered ? [tx.registered, fmtDate(d.registered)] : [tx.year, d.year], [c.use ? tx.sinceTitleOther : tx.sinceTitle, sinceText(d.since)], c.use || c.unreadable ? [] : [tx.logbook, c.issuerRole ? tx.certified : originText(c)]].filter((r) => r[1]);
  // The registration, from the car's details (not a sealed entry), at its place in the story.
  // Entries of an earlier owner that were not handed over: one line, not one unreadable box each.
  const hidden = c.entries.filter((e) => !e.data && e.previous);
  const story = c.entries.filter((e) => e.data || !e.previous);
  if (hidden.length) story.push({ previousGroup: true, count: hidden.length, data: { date: "0000-00-00" } });
  if (d.registered) story.unshift({ registration: true, data: { date: d.registered } });
  // A used car's purchase, from the details; when it was the handover through CarTrace, its km go on that row.
  const handover = d.since && d.since.how === "used" && d.received && d.since.date === d.received.slice(0, 10);
  if (d.since && d.since.how === "used" && !handover) story.push({ purchase: true, data: { date: d.since.date, km: Number(d.since.km) } });
  for (const u of c.updates || []) story.push({ update: true, kind: u.kind, data: { date: u.date }, blockNumber: u.blockNumber });
  const day = (e) => (e.data && e.data.date) || "9999-12-31";
  story.sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : (a.blockNumber || 0) - (b.blockNumber || 0)));
  // The latest entries first; the rest of the story on request (the updates of the details do not count).
  const LATEST = 5;
  const latest = story.slice().reverse();
  let shown = 0;
  const cut = st.storyAll ? -1 : latest.findIndex((e) => !e.update && ++shown > LATEST);
  const last = lastDated(c);
  return h("section", { class: "car-page" },
    carHead(c, carName(c), d.plate, last ? last.km : null),
    c.unreadable ? h("p", { class: "warn" }, tx.unreadable) : null,
    c.use ? viewMine(c) : viewToConfirm(c),
    c.pending !== ZERO_ADDRESS && !c.use ? h("div", { class: "pending" }, h("p", {}, tx.offerPending(c.pending)), btn(tx.cancelOffer, cancelOffer, "ghost small")) : null,
    c.key ? viewInspection(c) : null,
    h("h3", { class: "part" }, tx.story),
    story.length
      ? h("ul", { class: "entries story" }, (cut < 0 ? latest : latest.slice(0, cut)).map((e) => h("li", { class: e.update ? "thin" : e.registration || e.purchase ? "registration" : null },
          e.update
            ? [h("div", { class: "entry-head" }, h("b", {}, { offered: tx.versionOffered, received: tx.versionReceived, moved: tx.versionMoved, access: tx.versionAccess }[e.kind] || tx.detailsUpdated), h("span", { class: "dim" }, fmtDate(e.data.date))),
               handover && e.kind === "received" && e.data.date === d.since.date ? h("div", { class: "entry-km" }, tx.lastKm(Number(d.since.km))) : null,
               h("p", { class: "dim small" }, { offered: tx.versionOfferedNote, received: tx.versionReceivedNote, moved: tx.versionMovedNote, access: tx.versionAccessNote }[e.kind] || tx.detailsUpdatedNote)]
            : e.registration
            ? [h("div", { class: "entry-head" }, h("b", {}, tx.registration), h("span", { class: "dim" }, fmtDate(e.data.date))),
               d.since && d.since.how === "new" ? h("div", { class: "entry-km" }, tx.lastKm(0), " · ", tx.sinceNew) : null,
               h("p", { class: "dim small" }, tx.registrationNote)]
            : e.purchase
            ? [h("div", { class: "entry-head" }, h("b", {}, tx.purchase), h("span", { class: "dim" }, fmtDate(e.data.date))),
               h("div", { class: "entry-km" }, tx.lastKm(e.data.km)), h("p", { class: "dim small" }, tx.registrationNote)]
            : e.previousGroup
            ? [h("div", { class: "entry-head" }, h("b", {}, tx.previousHidden(e.count)), h("span", { class: "dim" }, "")), h("p", { class: "dim small" }, tx.previousHiddenNote)]
            : e.data
            ? [e.previous ? h("span", { class: "tag" }, tx.previousOwner) : null, e.data.by && typeof e.data.by.tag === "string" ? h("span", { class: "tag by" }, tx.addedBy(e.data.by.tag)) : null, h("div", { class: "entry-head" }, h("b", {}, (tx.kinds[e.data.kind] || e.data.kind)), h("span", { class: "dim" }, fmtDate(e.data.date))),
               h("div", { class: "entry-km" }, tx.lastKm(Number(e.data.km)), " ", e.sealOk ? h("span", { class: "seal ok", title: tx.kmOkHint }, "✓ " + tx.kmOk) : h("span", { class: "seal bad" }, tx.kmBad)),
               e.data.kind === "start" ? h("p", { class: "dim small" }, tx.startNote) : null,
               e.down ? h("p", { class: "warn small" }, tx.kmDown(e.down, Number(e.data.km))) : null,
               e.beforeRegistration ? h("p", { class: "warn small" }, tx.beforeRegistration) : null,
               e.data.costCents !== undefined || e.data.litres !== undefined ? h("div", { class: "dim small" }, [e.data.costCents !== undefined ? tx.money(e.data.costCents) : null, e.data.litres !== undefined ? `${tx.num(e.data.litres, 2)} l` : null, e.data.litres && e.data.costCents ? `${tx.money(e.data.costCents / e.data.litres)}/l` : null].filter(Boolean).join(" · ")) : null,
               e.data.note ? h("p", { class: "note" }, e.data.note) : null,
               Array.isArray(e.data.photos) && e.data.photos.length ? h("div", { class: "thumbs" }, e.data.photos.map((p) => h("img", { alt: "", class: "thumb", "data-ref": p.ref, "data-hash": p.hash, "data-kid": e.kid || c.kid, onclick: (ev) => { if (ev.target.src) { st.lightbox = ev.target.src; render(); } } }))) : null]
            : h("span", { class: "dim" }, tx.unreadable))))
      : h("p", { class: "empty" }, tx.noEntries),
    cut < 0 ? null : btn(tx.wholeStory, () => { st.storyAll = true; render(); }, "ghost wide"),
    c.key ? viewStats(c) : null,
    rows.length ? fold("details", tx.carData, h("dl", { class: "details" }, rows.map(([k, v]) => [h("dt", {}, k), dd(v)]))) : null,
    c.use ? btn(tx.leave, leaveCar, "ghost wide leave") : [viewPeople(c), c.key && c.details ? viewManage(c) : null],
    c.key ? entryBar() : null);
}

/** What will be sealed, before the account is asked: every value, what stays encrypted, what becomes public. */
function viewReview() {
  const tx = t();
  const r = st.review;
  if (!r) return st.car ? viewCar() : viewCars();
  const v = r.values;
  if (r.type === "details") return viewReviewDetails(r);
  if (r.type === "sell") return viewReviewSell(r);
  if (r.type === "share") return viewReviewShare(r);
  const waiting = r.type === "waiting", toOwner = r.type === "entry" && st.car.use; // confirmed by the owner, or sent to them
  const above = waiting || toOwner ? P.readingAbove(readingsOf(st.car), v) : null;
  const photos = waiting ? r.photos : r.type === "entry" ? st.photos || [] : [];
  const rows = r.type === "car"
    ? [[tx.vin.replace(/ \(.*\)$/, ""), v.vin], [tx.make, v.make], [tx.model, v.model], [tx.trim.replace(/ \(.*\)$/, ""), v.trim], [tx.registered, fmtDate(v.registered)], [tx.plate.replace(/ \(.*\)$/, ""), v.plate], [tx.sinceTitle, sinceText(v.since)], [tx.startKm, tx.lastKm(v.km)]]
    : [[tx.kind, tx.kinds[v.kind] || v.kind], [tx.date, fmtDate(v.date)], [tx.km, tx.lastKm(v.km)], [tx.cost.replace(/ \(.*\)$/, ""), v.costCents !== undefined ? tx.money(v.costCents) : ""], [tx.litres.replace(/ \(.*\)$/, ""), v.litres !== undefined ? tx.num(v.litres, 2) : ""], [tx.note.replace(/ \(.*\)$/, ""), v.note]];
  return h("section", { class: "panel review" },
    h("h2", {}, r.type === "car" ? tx.reviewCarTitle : toOwner ? tx.reviewSendTitle : tx.reviewEntryTitle),
    r.type === "car" ? null : h("p", { class: "dim" }, st.car.use ? useName(st.car.use) : carName(st.car)),
    waiting ? h("p", {}, tx.addedBy(r.waiting.profile.tag)) : null,
    h("p", { class: "forever" }, toOwner ? tx.reviewSendNote(st.car.use.ownerProfile.tag) : tx.reviewForever),
    above !== null ? h("p", { class: "warn" }, tx.kmAbove(above)) : null,
    r.vinWarning ? h("p", { class: "warn" }, tx.vinCheck) : null,
    r.duplicate ? h("p", { class: "warn" }, tx.alreadyInLogbook) : null,
    r.certified ? h("p", { class: "msg err" }, tx.alreadyCertified) : null,
    h("h3", { class: "sub" }, toOwner ? tx.reviewPrivateSend : waiting || (r.type === "entry" && (st.car.people || []).some((p) => p.scope === "story")) ? tx.reviewPrivateShared : tx.reviewPrivate),
    h("dl", { class: "details" }, rows.filter((x) => x[1] !== "" && x[1] !== undefined && x[1] !== null).map(([k, val]) => [h("dt", {}, k), dd(val)])),
    photos.length ? h("div", { class: "thumbs" }, photos.map((p) => h("img", { src: p.url, alt: "", class: "thumb" }))) : null,
    toOwner ? null : [h("h3", { class: "sub" }, tx.reviewPublic),
      h("p", { class: "dim" }, r.type === "car" ? tx.publicCar : tx.publicEntry),
      h("p", { class: "dim small" }, tx.reviewConfirms(r.type === "car" ? 2 : 1))],
    h("div", { class: "actions" },
      r.certified ? null : btn(toOwner ? tx.sendIt : tx.sealIt, r.type === "car" ? confirmCar : waiting ? confirmWaiting : confirmEntry, "primary"),
      waiting ? btn(tx.refuse, () => refuseWaiting(r.waiting), "ghost") : null,
      btn(waiting ? tx.back : tx.edit, () => { st.msg = null; st.view = r.back; render(); }, "ghost")));
}

function viewReviewDetails(r) {
  const tx = t();
  const label = { make: tx.make, model: tx.model, trim: tx.trim.replace(/ \(.*\)$/, ""), registered: tx.registered, plate: tx.plate.replace(/ \(.*\)$/, ""), since: tx.sinceTitle };
  const show = (f, v) => (f === "registered" && v ? fmtDate(v) : v || "—");
  return h("section", { class: "panel review" },
    h("h2", {}, tx.reviewDetailsTitle), h("p", { class: "dim" }, carName(st.car)),
    h("p", { class: "forever" }, tx.reviewDetailsForever),
    h("h3", { class: "sub" }, tx.reviewPrivate),
    h("dl", { class: "details changes" }, r.changes.map(([f, a, b]) => [h("dt", {}, label[f]), h("dd", {}, h("s", { class: "dim" }, show(f, a)), " → ", h("b", {}, show(f, b)))])),
    h("h3", { class: "sub" }, tx.reviewPublic),
    h("p", { class: "dim" }, tx.publicDetails),
    h("p", { class: "dim small" }, tx.reviewConfirms(1)),
    h("div", { class: "actions" }, btn(tx.sealIt, confirmDetails, "primary"), btn(tx.edit, () => { st.msg = null; st.view = "editCar"; render(); }, "ghost")));
}

/** A profile as LUKSO shows it: its picture (or its initial) and "@name#abcd". */
function profileChip(p, extra) {
  const img = p.picture ? h("img", { src: GATEWAY + p.picture.slice(7), alt: "", class: "avatar", onerror: (e) => { e.target.replaceWith(h("span", { class: "avatar letter" }, (p.name || "#").slice(0, 1).toUpperCase())); } })
    : h("span", { class: "avatar letter" }, (p.name || "#").slice(0, 1).toUpperCase());
  return h("span", { class: "chip" }, img, h("span", { class: "chip-text" }, h("b", {}, p.tag), extra || null));
}

function viewReviewSell(r) {
  const tx = t();
  const v = r.values;
  return h("section", { class: "panel review" },
    h("h2", {}, v.move ? tx.reviewMoveTitle : tx.reviewSellTitle), h("p", { class: "dim" }, carName(st.car)),
    h("p", { class: "forever" }, v.move ? tx.reviewMoveForever : tx.reviewSellForever),
    h("p", { class: "dim small" }, v.move ? tx.moveTo : tx.buyer),
    h("div", { class: "chosen" }, profileChip(v.profile, h("small", { class: "mono" }, v.buyer))),
    v.move ? null : h("dl", { class: "details" }, h("dt", {}, tx.withEntriesLabel), h("dd", {}, v.withEntries ? tx.withEntriesYes : tx.withEntriesNo)),
    (st.car.waiting || []).length ? h("p", { class: "warn" }, tx.saleWaiting(st.car.waiting.length)) : null,
    (st.car.people || []).length ? h("p", { class: "warn" }, v.move ? tx.movePeople : tx.salePeople) : null,
    h("p", { class: "dim" }, v.move ? tx.moveNote : v.withEntries ? tx.sellWithEntriesNote : tx.sellWithoutEntriesNote),
    h("h3", { class: "sub" }, tx.reviewPublic),
    h("p", { class: "dim" }, tx.publicSell),
    h("p", { class: "dim small" }, tx.reviewConfirms(2) + " " + tx.needAdminNote),
    h("div", { class: "actions" }, btn(v.move ? tx.moveIt : tx.offerIt, confirmSell, "primary"), btn(tx.edit, () => { st.msg = null; st.view = "sell"; render(); }, "ghost")));
}

function viewSell() {
  const tx = t();
  const results = st.sellResults || [];
  return h("section", { class: "panel" }, h("h2", {}, st.sellMove ? tx.moveTitle : tx.sellTitle), h("p", { class: "dim" }, carName(st.car)),
    h("p", { class: "dim" }, st.sellMove ? tx.moveLead : tx.sellLead),
    form(searchBuyer,
      h("label", {}, st.sellMove ? tx.searchMine : tx.searchBuyer, h("div", { class: "search" }, h("input", { type: "search", name: "q", placeholder: tx.searchPlaceholder, autocapitalize: "none", spellcheck: "false", required: true }), h("button", { type: "submit", class: "small", disabled: st.busy ? true : null }, tx.search)), h("span", { class: "hint" }, st.sellMove ? tx.searchMineHint : tx.searchHint))),
    results.length ? h("ul", { class: "people" }, results.map((p) => h("li", {},
      h("button", { type: "button", class: "person" + (st.sellChosen && st.sellChosen.address === p.address ? " chosen" : ""), disabled: p.canReceive ? null : true, onclick: () => { st.sellChosen = p; st.msg = null; render(); } },
        profileChip(p, h("small", {}, p.you ? tx.thisIsYou : p.canReceive ? tx.canReceive : tx.cannotReceive)))))) : null,
    form(sellCar,
      st.sellMove ? null : h("fieldset", { class: "choice" }, h("legend", {}, tx.withEntriesLabel),
        h("label", { class: "radio" }, h("input", { type: "radio", name: "withEntries", value: "yes", checked: true }), h("span", {}, h("b", {}, tx.withEntriesYes), h("small", {}, tx.withEntriesYesHint))),
        h("label", { class: "radio" }, h("input", { type: "radio", name: "withEntries", value: "no" }), h("span", {}, h("b", {}, tx.withEntriesNo), h("small", {}, tx.withEntriesNoHint)))),
      h("button", { type: "submit", class: "primary", disabled: st.busy || !st.sellChosen ? true : null }, st.sellChosen ? (st.sellMove ? tx.reviewMoveTo : tx.reviewOfferTo)(st.sellChosen.tag) : st.sellMove ? tx.chooseMineFirst : tx.chooseBuyerFirst)),
    btn(tx.back, () => { st.msg = null; st.view = "car"; render(); }, "link"));
}

/** A car offered to this account: its details (readable: the offer gave this account its key), then receive it. */
function viewReceive() {
  const tx = t();
  const c = st.receiving;
  const d = c.details || {};
  const today = new Date().toISOString().slice(0, 10);
  const known = lastReading(c);
  const move = d.offerKind === "move";
  const rows = [[tx.vin.replace(/ \(.*\)$/, ""), d.vin], [tx.plate.replace(/ \(.*\)$/, ""), d.plate], d.registered ? [tx.registered, fmtDate(d.registered)] : [tx.year, d.year]].filter((x) => x[1]);
  return h("section", { class: "panel review" },
    h("h2", {}, move ? tx.receiveMoveTitle : tx.receiveTitle), h("p", {}, h("b", {}, carName(c)), " ", statusTag(c)),
    c.unreadable ? h("p", { class: "warn" }, tx.unreadable) : h("dl", { class: "details" }, rows.map(([k, v]) => [h("dt", {}, k), dd(v)])),
    h("p", { class: "forever" }, move ? tx.receiveMoveForever : tx.receiveForever),
    form(receiveCar,
      h("p", { class: move ? "warn" : "dim small" }, move ? tx.receiveMoveWarn : tx.handoverLead),
      move ? null : h("div", { class: "grid2" },
        field(tx.handoverDate, { type: "date", name: "handoverDate", min: d.registered || "1900-01-01", max: today, value: today, required: true }),
        field(tx.handoverKm, { type: "number", name: "handoverKm", min: known !== null ? String(known) : "0", inputmode: "numeric", value: known !== null ? String(known) : "", required: true }, known !== null ? tx.handoverKmHint(tx.lastKm(known)) : null)),
      h("p", { class: "dim small" }, tx.reviewConfirms(2) + " " + tx.needAdminNote),
      h("div", { class: "actions" }, submit(move ? tx.receiveMoveIt : tx.receiveIt), btn(tx.back, () => { st.msg = null; st.receiving = null; st.view = "cars"; render(); }, "ghost"))));
}

function viewEditCar() {
  const tx = t();
  const d = st.car.details;
  return h("section", { class: "panel" }, h("h2", {}, tx.editTitle), h("p", { class: "dim" }, carName(st.car)),
    h("dl", { class: "details" }, h("dt", {}, tx.vin.replace(/ \(.*\)$/, "")), dd(d.vin)),
    h("p", { class: "dim small" }, tx.vinFixed),
    form(editDetails,
      h("div", { class: "grid2" },
        field(tx.make, { type: "text", name: "make", maxlength: "40", value: d.make, required: true }),
        field(tx.model, { type: "text", name: "model", maxlength: "60", value: d.model, required: true }),
        field(tx.trim, { type: "text", name: "trim", maxlength: "60", value: d.trim || "" }),
        field(tx.registered, { type: "date", name: "registered", min: "1900-01-01", max: new Date().toISOString().slice(0, 10), value: d.registered || "" }, d.registered ? null : tx.registeredMissing),
        field(tx.plate, { type: "text", name: "plate", maxlength: "12", value: d.plate || "", autocapitalize: "characters" })),
      sinceFields(d.since),
      d.since ? null : h("p", { class: "dim small" }, tx.sinceMissingNote),
      submit(tx.reviewChanges)),
    btn(tx.back, () => { st.msg = null; st.view = "car"; render(); }, "link"));
}

// ------------------------------------------------------------------ photos in the story

const photoUrls = new Map(); // ref -> object URL, for this page's life
/** Opens the photos on screen (fetched, checked against their fingerprint, decrypted with the car key). */
async function loadPhotos() {
  const imgs = [...document.querySelectorAll("img[data-ref]")];
  const car = st.car;
  const one = async (img) => {
    const ref = img.getAttribute("data-ref");
    try {
      if (!photoUrls.has(ref)) {
        const bytes = await fetchFile(ref, img.getAttribute("data-hash"));
        const kid = img.getAttribute("data-kid");
        const plain = await C.decryptBlob(car.keyring[kid] || car.key, kid, bytes);
        photoUrls.set(ref, URL.createObjectURL(new Blob([plain], { type: "image/jpeg" })));
      }
      img.src = photoUrls.get(ref);
      img.classList.add("ready");
    } catch { img.classList.add("broken"); img.alt = t().photoUnreadable; }
  };
  // Three at a time: quicker than one by one, without flooding a phone's connection.
  await pool(imgs, 3, one);
  // The photos of the entries waiting: from the server, each with its entry's own key.
  const entries = [...(car.waiting || []), ...(car.mine || [])];
  await pool([...document.querySelectorAll("img[data-waiting]")], 3, async (img) => {
    const id = img.getAttribute("data-waiting"), e = entries.find((x) => x.id === img.getAttribute("data-entry"));
    try {
      if (!photoUrls.has(id)) photoUrls.set(id, URL.createObjectURL(new Blob([await waitingPhoto(e, id)], { type: "image/jpeg" })));
      img.src = photoUrls.get(id);
      img.classList.add("ready");
    } catch { img.classList.add("broken"); img.alt = t().photoUnreadable; }
  });
}

// ------------------------------------------------------------------ statistics and charts

const SVG = "http://www.w3.org/2000/svg";
function svg(tag, attrs, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const W = 320, H = 140, PAD = 24;

/** The mileage over time, as a line from the first reading to the last. */
function chartKm(track) {
  const tx = t();
  if (track.length < 2) return null;
  const t0 = track[0].t, t1 = track[track.length - 1].t || t0 + 1;
  const k0 = track[0].km, k1 = Math.max(track[track.length - 1].km, k0 + 1);
  const x = (tt) => PAD + ((tt - t0) / Math.max(1, t1 - t0)) * (W - 2 * PAD);
  const y = (km) => H - PAD - ((km - k0) / (k1 - k0)) * (H - 2 * PAD);
  const pts = track.map((p) => `${x(p.t).toFixed(1)},${y(p.km).toFixed(1)}`).join(" ");
  return h("figure", { class: "chart" }, h("figcaption", {}, tx.chartKm),
    svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": tx.chartKm },
      svg("line", { x1: PAD, y1: H - PAD, x2: W - PAD, y2: H - PAD, class: "axis" }),
      svg("polyline", { points: `${PAD},${H - PAD} ${pts} ${x(t1).toFixed(1)},${H - PAD}`, class: "area" }),
      svg("polyline", { points: pts, class: "line" }),
      track.map((p) => svg("circle", { cx: x(p.t).toFixed(1), cy: y(p.km).toFixed(1), r: 3, class: "dot" })),
      svg("text", { x: PAD, y: 14, class: "label" }, tx.lastKm(k1)),
      svg("text", { x: PAD, y: H - 6, class: "label" }, fmtDate(t0)),
      svg("text", { x: W - PAD, y: H - 6, class: "label end" }, fmtDate(t1))));
}

/** The last 12 months' spending, as bars. */
function chartMonths(monthly, total, caption) {
  const tx = t();
  if (!monthly.some((m) => m.cents > 0)) return h("figure", { class: "chart" }, h("figcaption", {}, caption), h("p", { class: "empty" }, tx.noSpending));
  const max = Math.max(...monthly.map((m) => m.cents));
  const bw = (W - 2 * PAD) / monthly.length;
  const loc = st.lang === "it" ? "it-IT" : "en-GB";
  // Under each column its month (its initial; with more than 12 columns, every other one) or its year.
  const every = monthly.length > 12 ? 2 : 1;
  const label = (m, i) => (i % every ? "" : m.unit === "year" ? (monthly.length > 6 ? "'" + String(m.year).slice(2) : String(m.year)) : new Date(2000, m.month, 1).toLocaleDateString(loc, { month: "narrow" }));
  return h("figure", { class: "chart" }, h("figcaption", {}, caption, h("b", { class: "fig-total" }, tx.money(total))),
    svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": caption },
      svg("line", { x1: PAD, y1: H - PAD, x2: W - PAD, y2: H - PAD, class: "axis" }),
      monthly.map((m, i) => {
        const bh = m.cents ? Math.max(2, (m.cents / max) * (H - 2 * PAD - 8)) : 0;
        return [svg("rect", { x: (PAD + i * bw + Math.min(3, bw / 6)).toFixed(1), y: (H - PAD - bh).toFixed(1), width: Math.max(1, bw - 2 * Math.min(3, bw / 6)).toFixed(1), height: bh.toFixed(1), rx: 3, class: "bar" }, svg("title", {}, `${m.key}: ${tx.money(m.cents)}`)),
          svg("text", { x: (PAD + i * bw + bw / 2).toFixed(1), y: H - 8, class: "label mid" }, label(m, i))];
      }),
      svg("text", { x: PAD, y: 14, class: "label" }, tx.money(max))));
}

/** The period by kind: how much (a bar), how many entries, the share of the spending, the latest one. */
function chartKinds(byKind) {
  const tx = t();
  if (!byKind.length) return null;
  const max = Math.max(1, ...byKind.map((k) => k.cents));
  return h("figure", { class: "chart" }, h("figcaption", {}, tx.kindsSummary),
    h("ul", { class: "kinds" }, byKind.map((k) => {
      const bar = h("span", { class: "kind-bar" });
      bar.style.width = `${k.cents ? Math.max(4, (k.cents / max) * 100).toFixed(1) : 0}%`;
      const more = [tx.kindCount(k.count), k.cents ? `${Math.round(k.share * 100)}%` : null, k.last ? tx.lastOn(fmtDate(k.last)) : null].filter(Boolean).join(" · ");
      return h("li", {}, h("span", { class: "kind-name" }, tx.kinds[k.kind] || k.kind), h("span", { class: "kind-track" }, bar), h("b", {}, k.cents ? tx.money(k.cents) : "—"), h("span", { class: "kind-more" }, more));
    })));
}

const { KINDS } = P;

/** An inspection already due goes to the top of the page; one still ahead is among the statistics. */
function viewInspection(car) {
  const tx = t(), d = car.details || {};
  const s = carStats(car.entries, { registered: d.registered, since: d.since });
  return s.nextInspection && s.inspectionOverdue ? h("div", { class: "alert" }, h("b", {}, tx.inspectionAlert(fmtMonth(s.nextInspection))), h("p", { class: "dim small" }, tx.inspectionNote)) : null;
}
/** Four figures at a glance; all the others, the charts and the spending by period open on request. */
function viewStats(car) {
  const tx = t();
  const registered = car.details && car.details.registered;
  const today = new Date().toISOString().slice(0, 10);
  const since = car.details && car.details.since;
  const all = carStats(car.entries, { registered, since });
  if (st.statsPeriod && !["last12", "custom"].includes(st.statsPeriod) && !all.years.includes(st.statsPeriod)) st.statsPeriod = "last12";
  const choice = st.statsPeriod || "last12";
  const period = choice === "custom" ? { from: st.statsFrom || registered || null, to: st.statsTo || today } : choice;
  const kind = KINDS.includes(st.statsKind) ? st.statsKind : "all";
  const s = carStats(car.entries, { period, kind, registered, since });
  const tiles = [
    s.spentTotal > 0 ? [tx.money(s.spentTotal), tx.spentTotal] : null,
    s.costPerKm ? [tx.money(s.costPerKm), tx.costPerKm] : null,
    s.consumption ? [`${tx.num(s.consumption, 1)} l/100 km`, tx.consumption] : null,
    s.kmPerMonth ? [tx.num(s.kmPerMonth), tx.kmPerMonth] : null,
    s.kmDriven > 0 ? [tx.num(s.kmDriven), s.origin ? (car.use ? tx.kmDrivenOther : tx.kmDrivenOwned) : tx.kmDriven] : null,
    s.kmPerYear ? [tx.num(s.kmPerYear), tx.kmPerYear] : null,
    s.kmPerYearOwned ? [tx.num(s.kmPerYearOwned), car.use ? tx.kmPerYearOther : tx.kmPerYearOwned] : null,
    s.spent12 > 0 && s.spent12 !== s.spentTotal ? [tx.money(s.spent12), tx.spent12] : null,
    s.pricePerLitre ? [tx.money(s.pricePerLitre), tx.pricePerLitre] : null,
    s.nextInspection && !s.inspectionOverdue ? [fmtMonth(s.nextInspection), tx.nextInspection] : null,
  ].filter(Boolean);
  const tileList = (list, cls = "") => h("div", { class: "tiles " + cls }, list.map(([n, label]) => h("div", { class: "tile" }, h("b", {}, n), h("span", {}, label))));
  const km = chartKm(s.track);

  // The period: the last 12 months, a year with spending, or dates of the owner's choice; and a kind, or all.
  const set = (key) => (e) => { st[key] = e.target.value; render(); };
  const periods = [["last12", tx.last12], ...s.years.map((y) => [y, y]), ["custom", tx.periodCustom]];
  const kindsHere = KINDS.filter((k) => car.entries.some((e) => e.data && e.data.kind === k));
  const controls = h("div", { class: "period-controls" },
    h("label", { class: "period" }, tx.period, h("select", { name: "statsPeriod", onchange: set("statsPeriod") },
      periods.map(([v, label]) => h("option", { value: v, selected: choice === v ? true : null }, label)))),
    choice === "custom" ? h("label", { class: "period" }, tx.from, h("input", { type: "date", name: "statsFrom", value: s.range.from, max: today, onchange: set("statsFrom") })) : null,
    choice === "custom" ? h("label", { class: "period" }, tx.to, h("input", { type: "date", name: "statsTo", value: s.range.to, max: today, onchange: set("statsTo") })) : null,
    h("label", { class: "period" }, tx.kindFilter, h("select", { name: "statsKind", onchange: set("statsKind") },
      [["all", tx.allKinds], ...kindsHere.map((k) => [k, tx.kinds[k]])].map(([v, label]) => h("option", { value: v, selected: kind === v ? true : null }, label)))));
  const periodTiles = [
    [tx.money(s.spentPeriod), kind === "all" ? tx.spentInPeriod : tx.spentKindInPeriod(tx.kinds[kind])],
    s.kmPeriod > 0 ? [tx.num(s.kmPeriod), tx.kmInPeriod] : null,
    s.costPerKmPeriod ? [tx.money(s.costPerKmPeriod), tx.costPerKmPeriod] : null,
    [String(s.entriesPeriod), tx.entriesInPeriod],
  ].filter(Boolean);
  const caption = (kind === "all" ? (s.unit === "year" ? tx.chartYears : tx.chartMonths) : `${s.unit === "year" ? tx.chartYears : tx.chartMonths} · ${tx.kinds[kind]}`);
  const periodCharts = [chartMonths(s.monthly, s.spentPeriod, caption), chartKinds(s.byKind)].filter(Boolean);

  return h("section", { class: "stats" },
    h("h3", { class: "part" }, tx.stats),
    tiles.length ? tileList(tiles.slice(0, 4), "car-tiles") : h("p", { class: "empty" }, tx.statsEmpty),
    tiles.length > 4 || km || s.entries > 1 ? fold("stats", tx.allStats,
      tiles.length > 4 ? tileList(tiles.slice(4), "car-tiles") : null,
      s.nextInspection && !s.inspectionOverdue ? h("p", { class: "dim small" }, tx.inspectionNote) : null,
      km ? h("div", { class: "charts" }, km) : null,
      s.entries > 1 ? h("div", { class: "period-box" },
        h("h3", {}, tx.inPeriod, h("span", { class: "dim small" }, ` ${fmtDate(s.range.from)} – ${fmtDate(s.range.to)}`)),
        controls,
        tileList(periodTiles),
        h("div", { class: "charts" }, periodCharts)) : null) : null);
}

function viewEntry() {
  const tx = t();
  const today = new Date().toISOString().slice(0, 10);
  const kinds = KINDS;
  return h("section", { class: "panel" }, h("h2", {}, tx.newEntry), h("p", { class: "dim" }, st.car.use ? useName(st.car.use) : carName(st.car)),
    form(addEntry,
      h("label", {}, tx.kind, h("select", { name: "kind" }, kinds.map((k) => h("option", { value: k }, tx.kinds[k])))),
      h("div", { class: "grid2" },
        field(tx.date, { type: "date", name: "date", value: today, max: today, required: true }),
        field(tx.km, { type: "number", name: "km", min: "0", inputmode: "numeric", required: true })),
      h("div", { class: "grid2" },
        field(tx.cost, { type: "text", name: "cost", inputmode: "decimal" }),
        field(tx.litres, { type: "text", name: "litres", inputmode: "decimal" }, tx.litresHint)),
      h("label", {}, tx.note, h("textarea", { name: "note", rows: "3", maxlength: "1000" }), h("span", { class: "hint" }, tx.noteHint)),
      h("div", { class: "photos-field" },
        h("span", { class: "label" }, tx.photos),
        (st.photos || []).length ? h("div", { class: "thumbs" }, st.photos.map((p, i) => h("span", { class: "thumb-wrap" }, h("img", { src: p.url, alt: "", class: "thumb" }), h("button", { type: "button", class: "thumb-x", "aria-label": tx.removePhoto, onclick: () => removePhoto(i) }, "×")))) : null,
        (st.photos || []).length < MAX_PHOTOS ? h("label", { class: "file-btn" }, tx.addPhoto, h("input", { type: "file", accept: "image/*", multiple: true, onchange: (e) => addPhotos(e.target) })) : null,
        h("span", { class: "hint" }, tx.photosHint)),
      submit(st.car.use ? tx.checkEntry : tx.saveEntry)),
    btn(tx.back, () => { st.msg = null; st.view = "car"; render(); }, "link"));
}

/** The values typed in the form on screen, by field name (kept in memory only, never stored). */
function keepDraft() {
  if (!st.shown) return;
  const d = {};
  for (const el of document.querySelectorAll("#app form [name]")) {
    if (el.type === "file") continue; // a file stays in st.photos, never in a draft
    if (el.type === "radio") { if (el.checked) d[el.name] = el.value; continue; } // the choice, not each option's value
    if (el.type === "checkbox") { d[el.name] = el.checked ? "on" : ""; continue; }
    d[el.name] = el.value;
  }
  if (Object.keys(d).length) st.drafts[st.shown] = d;
}
function restoreDraft() {
  const d = st.drafts[st.view];
  if (!d) return;
  for (const el of document.querySelectorAll("#app form [name]")) {
    if (d[el.name] === undefined || el.type === "file") continue;
    if (el.type === "radio") el.checked = el.value === d[el.name];
    else if (el.type === "checkbox") el.checked = d[el.name] === "on";
    else el.value = d[el.name];
  }
}
/** After a successful save: the view's form starts empty next time. */
const doneWith = (view) => { delete st.drafts[view]; if (st.shown === view) st.shown = null; }; // not saved again on the next redraw

const langBtn = (cls) => btn(t().lang, () => { st.lang = st.lang === "it" ? "en" : "it"; try { localStorage.setItem("cartrace.lang", st.lang); } catch { /* private mode */ } st.msg = null; render(); }, cls);

function render() {
  const tx = t();
  keepDraft();
  document.documentElement.lang = st.lang;
  document.title = tx.title;
  const views = { start: viewStart, keyNew: viewKeyNew, keyWords: viewKeyWords, unlock: viewUnlock, recover: viewRecover, cars: viewCars, add: viewAdd, car: viewCar, entry: viewEntry, review: viewReview, editCar: viewEditCar, sell: viewSell, receive: viewReceive, share: viewShare, invite: viewInvite };
  document.getElementById("app").replaceChildren(...[
    h("header", { class: "top" },
      h("a", { class: "brand", href: "/" }, h("span", { class: "logo" }, "Car", h("b", {}, "Trace")), h("span", { class: "dim" }, " · " + tx.brandSub)),
      h("div", { class: "top-actions" },
        st.account ? null : langBtn("ghost small"),
        st.account ? btn(tx.signOut, signOut, "ghost small") : null)),
    st.msg ? h("div", { class: "msg " + st.msg.cls, role: "status" }, st.msg.text) : null,
    h("main", {}, (views[st.view] || viewStart)()),
    st.busy ? h("div", { class: "busy", role: "status" }, h("span", { class: "spin" }), st.busy) : null,
    st.lightbox ? h("div", { class: "lightbox", role: "dialog", onclick: () => { st.lightbox = null; render(); } }, h("img", { src: st.lightbox, alt: "" }), h("button", { type: "button", class: "ghost small" }, t().close)) : null,
    h("footer", { class: "foot" },
      h("p", { class: "foot-by" }, h("span", { class: "logo small" }, "Car", h("b", {}, "Trace")), " · ", tx.serviceBy, " ", h("a", { href: "https://www.chainintegrate.it/", rel: "noopener" }, "Chain Integrate")),
      h("p", { class: "foot-links" },
        h("a", { href: st.lang === "en" ? "/en/" : "/" }, tx.site),
        h("a", { href: st.lang === "en" ? "/en/guida.html" : "/guida.html" }, tx.guide),
        h("a", { href: "https://account.chainintegrate.it/", rel: "noopener" }, "ChainIntegrate Account"),
        h("a", { href: st.lang === "en" ? "/en/privacy.html" : "/privacy.html" }, tx.privacy),
        h("a", { href: st.lang === "en" ? "/en/termini.html" : "/termini.html" }, tx.terms),
        h("a", { href: "mailto:info@chainintegrate.it" }, "info@chainintegrate.it")),
      st.account ? h("p", {}, langBtn("ghost small")) : null,
      h("p", { class: "foot-copy" }, `© ${new Date().getFullYear()} Chain Integrate · ${tx.by} `, h("a", { href: "https://www.linkedin.com/in/simone-cavalletti", rel: "noopener" }, "Simone Cavalletti"), " · ", h("a", { href: "https://www.linkedin.com/company/chainintegrate", rel: "noopener" }, "LinkedIn"))),
  ].filter(Boolean));
  restoreDraft();
  st.shown = st.view;
  if (st.view === "car" && st.car && (st.car.key || st.car.use)) loadPhotos();
}

// The phone may close a page left in the background (the ChainIntegrate Account app, the camera opened to take a
// photo): what is being typed is kept on leaving, when the owner keeps the logbook open on this device.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveWork(); else watch(); });
setInterval(watch, WATCH_MS);
window.addEventListener("pagehide", saveWork);

window.addEventListener("DOMContentLoaded", async () => {
  render();
  // A session from earlier (the cookie): straight to the logbook key.
  try { await afterSignIn(); } catch (e) {
    st.view = "start"; st.busy = null;
    if (e.body && e.body.error === "cartrace_not_enabled") { await device.forget(); st.msg = { text: t().notEnabled, cls: "err" }; }
    render();
  }
});
