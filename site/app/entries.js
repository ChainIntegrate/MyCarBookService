"use strict";
// What an entry of the logbook is beyond its form (docs/DESIGN.md §5.8): its kinds, the corrections (a new entry that
// names the one it corrects) and the insurance policy's own key. No page here, so the tests run it as it is.
const C = require("../lib/crypto");

const KINDS = ["fuel", "service", "repair", "tyres", "inspection", "insurance", "tax", "km", "note"];
const COVERS = ["theft", "glass", "assistance", "kasko", "other"];
/** Why an entry is corrected. The last two before "other" take it out of the counts instead of replacing its values. */
const REASONS = ["typing", "date", "km", "amount", "wrongCar", "double", "other"];
const VOIDS = ["wrongCar", "double"];

/** Insurance and road tax are paid at a desk: their entry repeats the latest km only because every entry seals one. */
const hasKm = (data) => data.kind !== "insurance" && data.kind !== "tax";

/**
 * The corrections applied: `entries` ({ id, seq, holder, data }, in the order they were sealed) → { counted, voided }.
 * A correction (data.fix.of: the id of the entry it corrects) takes that entry's place, with every earlier version in
 * `history`, the oldest first; when it takes the entry out of the counts it goes to `voided`. Only who wrote an entry
 * corrects it (`sameOwner` tells whether two accounts are one owner's): any other claim stays an entry of its own.
 */
function applyCorrections(entries, sameOwner = (a, b) => a === b) {
  const current = new Map(); // id of any version -> the version that counts now
  const live = new Set();
  for (const e of entries.slice().sort((a, b) => a.seq - b.seq)) {
    const fix = e.data && e.data.fix;
    const target = fix && typeof fix.of === "string" ? current.get(fix.of) : null;
    if (target && sameOwner(target.holder, e.holder)) {
      e.history = [...(target.history || []), target];
      live.delete(target);
      for (const x of e.history) current.set(x.id, e);
    }
    current.set(e.id, e);
    live.add(e);
  }
  const all = [...live];
  return { counted: all.filter((e) => !(e.history && e.data.fix.void)), voided: all.filter((e) => e.history && e.data.fix.void) };
}

// ------------------------------------------------------------------ the insurance policy's own key
//
// A sale with the entries gives the buyer every key of the car. The policy is not for the buyer, so an insurance entry
// keeps its values (and photos) under a key of its own, wrapped for the owner and for who sees the whole story; only
// its kind, date and seal are under the car's key. Those keys travel in the details (`policies`, wrapped for named
// accounts) when somebody is let into the story, or when the owner moves the car to another account of theirs.

const OUTER = ["kind", "date", "km"];
const newPolicyKid = () => "policy:" + [...globalThis.crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");

const wrapAll = async (key, holders) => { const keys = []; for (const k of holders) keys.push(await C.wrapFor(k, key)); return keys; };
const asObject = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

/** An insurance entry as it is stored: { kind, date, km, fix: what it replaces, sealed: the rest under `key` }. */
async function sealPolicy(entry, key, kid, holders) {
  const outer = {}, inner = {};
  for (const [k, v] of Object.entries(entry)) (OUTER.includes(k) ? outer : inner)[k] = v;
  if (entry.fix) outer.fix = { of: entry.fix.of, ...(entry.fix.void ? { void: true } : {}) };
  return { ...outer, sealed: asObject(await C.encryptFile(key, kid, inner, await wrapAll(key, holders))) };
}
/** The entry with its policy's values, or null when this account holds no key for it. `ring` gets the key found. */
async function openPolicy(data, ring, privateKey, publicKey) {
  try {
    const { sealed, ...outer } = data;
    if (!sealed || typeof sealed.kid !== "string" || !sealed.kid.startsWith("policy:")) return null;
    const key = ring[sealed.kid] || await C.unwrapMine(sealed.keys, privateKey, publicKey);
    if (!key) return null;
    const inner = await C.decryptFile(key, JSON.stringify(sealed));
    ring[sealed.kid] = key;
    return { ...inner, ...outer, ...(inner.fix ? { fix: inner.fix } : {}) };
  } catch { return null; }
}

/** The policies' keys for other accounts, to go in the details; null when there are none. */
async function boxPolicies(ring, holders) {
  if (!Object.keys(ring || {}).length) return null;
  const key = C.newCarKey();
  return asObject(await C.encryptFile(key, "policies", Object.fromEntries(Object.entries(ring).map(([kid, raw]) => [kid, C.b64(raw)])), await wrapAll(key, holders)));
}
async function unboxPolicies(box, ring, privateKey, publicKey) {
  try {
    const key = await C.unwrapMine(box.keys, privateKey, publicKey);
    if (!key) return;
    for (const [kid, raw] of Object.entries(await C.decryptFile(key, JSON.stringify(box)))) if (kid.startsWith("policy:") && !ring[kid]) ring[kid] = C.unb64(raw, 32);
  } catch { /* not for this account */ }
}

module.exports = { KINDS, COVERS, REASONS, VOIDS, hasKm, applyCorrections, newPolicyKid, sealPolicy, openPolicy, boxPolicies, unboxPolicies };
