"use strict";
// People who use a car without owning it (docs/DESIGN.md §5.7): what their entries, their card and the car's key for
// them look like. No page here, so the tests run it as it is.
const C = require("../lib/crypto");

// What they may write: insurance and road tax are the owner's.
const KINDS = ["fuel", "service", "repair", "tyres", "inspection", "km", "note"];

/** An entry written by another account, taken field by field (never as it came), or null when it does not hold. */
function cleanEntry(d, now = Date.now()) {
  if (!d || typeof d !== "object" || d.v !== 1 || !KINDS.includes(d.kind)) return null;
  if (typeof d.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !(Date.parse(d.date) <= now + 86400000)) return null;
  if (!Number.isInteger(d.km) || d.km < 0 || d.km > 5000000) return null;
  const out = { kind: d.kind, date: d.date, km: d.km, note: typeof d.note === "string" ? d.note.slice(0, 1000) : "" };
  if (d.costCents !== undefined) { if (!Number.isInteger(d.costCents) || d.costCents < 0 || d.costCents >= 1e9) return null; out.costCents = d.costCents; }
  if (d.litres !== undefined) { if (typeof d.litres !== "number" || !(d.litres > 0 && d.litres < 1000)) return null; if (d.kind === "fuel") out.litres = d.litres; }
  if (d.kind === "fuel" && typeof d.full === "boolean") out.full = d.full;
  if (d.kind === "service" && d.next && typeof d.next === "object") {
    const next = {};
    if (typeof d.next.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.next.date) && !Number.isNaN(Date.parse(d.next.date))) next.date = d.next.date;
    if (Number.isInteger(d.next.km) && d.next.km > 0 && d.next.km <= 5000000) next.km = d.next.km;
    if (Object.keys(next).length) out.next = next;
  }
  return out;
}

/** An entry sealed with a key of its own, for the car's owner and for who writes it: { file, key, kid }. */
async function sealPending(entry, publicKeys, { key = C.newCarKey(), kid = newPendingKid() } = {}) {
  const keys = [];
  for (const k of publicKeys) keys.push(await C.wrapFor(k, key));
  return { key, kid, file: await C.encryptFile(key, kid, { v: 1, ...entry }, keys) };
}
const newPendingKid = () => "pending:" + [...globalThis.crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** { entry (null when it does not hold), key, kid } of a waiting entry, or null when it is not for us. */
async function openPending(bytes, privateKey, publicKey) {
  try {
    const f = C.parseFile(bytes);
    const key = await C.unwrapMine(f.keys, privateKey, publicKey);
    if (!key) return null;
    return { key, kid: f.kid, entry: cleanEntry(await C.decryptFile(key, bytes)) };
  } catch { return null; }
}

/** The car as a person sees it without its story: make, model, plate, the latest km and its date, its deadlines' dates (never the policy). */
const cardOf = (details, last, due = {}) => ({ v: 1, make: details.make || "", model: details.model || "", trim: details.trim || "", plate: details.plate || "", km: last ? last.km : null, kmDate: last ? last.date : null, due });
async function sealCard(card, publicKeys) {
  const key = C.newCarKey(), keys = [];
  for (const k of publicKeys) keys.push(await C.wrapFor(k, key));
  return C.encryptFile(key, "card", card, keys);
}
async function openCard(bytes, privateKey, publicKey) {
  try {
    const key = await C.unwrapMine(C.parseFile(bytes).keys, privateKey, publicKey);
    return key ? await C.decryptFile(key, bytes) : null;
  } catch { return null; }
}

/** The latest reading that a new one of that date should not be under, or null: the km, for a warning. */
function readingAbove(readings, entry) {
  const over = readings.filter((r) => r.date <= entry.date && r.km > entry.km).map((r) => r.km);
  return over.length ? Math.max(...over) : null;
}

/** Whether the car's key is with the right accounts: who holds it and should not, and who should and does not. */
async function accessOf(wraps, publicKeys) {
  const want = new Set(await Promise.all(publicKeys.map((k) => C.keyId(k))));
  const have = new Set((wraps || []).map((w) => w.kid));
  return { extra: [...have].some((k) => !want.has(k)), missing: [...want].some((k) => !have.has(k)) };
}

/** Who added a car to CarTrace: "own" this account, "moved" another account of the same owner (its details say so since the move), "other" an earlier owner. */
function addedBy(issuer, details, account) {
  if (issuer === account) return "own";
  return details && details.moved && Array.isArray(details.movedFrom) && details.movedFrom.includes(issuer) ? "moved" : "other";
}

module.exports = { KINDS, cleanEntry, sealPending, newPendingKid, openPending, cardOf, sealCard, openCard, readingAbove, accessOf, addedBy };
