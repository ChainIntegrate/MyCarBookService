"use strict";
// What this device keeps, only when the owner chooses "keep the logbook open on this device" (IndexedDB, never sent):
// - the opened logbook key, as a CryptoKey that cannot be exported (the browser uses it, no script can read it out),
//   with the account, the key's public key and an end time; past that time, or after "Sign out", it is erased;
// - what the owner is typing (the form's values and the photos already re-encoded), with the same end time, so a page
//   closed by the phone in the background (the ChainIntegrate Account app, or the camera opened from the page) comes
//   back where it was.
// Every call fails quietly: without IndexedDB (private mode, blocked storage) the page works as before, in memory only.

const DB = "cartrace";
const STORE = "device";
const KEEP_HOURS = 12;

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const get = (k) => run("readonly", (s) => s.get(k));
const put = (k, v) => run("readwrite", (s) => s.put(v, k));

/** Keeps the opened key on this device for KEEP_HOURS: the end time (ms), or null when it could not be kept. */
async function remember(account, publicKey, privateKey) {
  const until = Date.now() + KEEP_HOURS * 3600000;
  try {
    await put("key", { account: account.toLowerCase(), publicKey, privateKey, until });
    return until;
  } catch { return null; }
}

/** The key kept for this account and logbook, still in time: { privateKey, until }, or null. */
async function recall(account, publicKey) {
  try {
    const r = await get("key");
    if (!r) return null;
    if (r.until <= Date.now() || r.account !== account.toLowerCase() || r.publicKey !== publicKey || !r.privateKey) {
      await forget();
      return null;
    }
    return { privateKey: r.privateKey, until: r.until };
  } catch { return null; }
}

/** Erases everything this device keeps. */
async function forget() {
  try { await run("readwrite", (s) => s.clear()); } catch { /* nothing kept */ }
}

/** What the owner is typing ({ view, tokenId, drafts, photos }), or null to erase it; only while the key is kept. */
async function keepWork(account, until, work) {
  try { await put("work", work ? { account: account.toLowerCase(), until, ...work } : null); } catch { /* memory only */ }
}

/** The work kept for this account, once (it is erased as it is read), or null. */
async function takeWork(account) {
  try {
    const w = await get("work");
    if (!w) return null;
    await put("work", null);
    return w.account === account.toLowerCase() && w.until > Date.now() ? w : null;
  } catch { return null; }
}

module.exports = { remember, recall, forget, keepWork, takeWork, KEEP_HOURS };
