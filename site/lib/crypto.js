"use strict";
// CarTrace's encryption for owners (docs/DESIGN.md §5.6): the owner's logbook key (P-256, opened by a password or a
// recovery code of 24 words), car keys by epoch, keys wrapped for a recipient's public key, encrypted files, the
// mileage seal. WebCrypto and ethers only, so the same file runs in the browser, in Android's WebView and in Node
// (tests). Every format carries a version: a new one is added beside it, never in its place.
const { Mnemonic, wordlists, keccak256, solidityPackedKeccak256, hexlify, getBytes } = require("ethers");

const subtle = () => globalThis.crypto.subtle;
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const te = new TextEncoder();
const td = new TextDecoder();

const PBKDF2_ITER = 600000;
const KIND = "cartrace-logbook-key";
const WRAP_INFO = "cartrace:wrap:v1";
const MAX_KEYS = 8;
const EC = { name: "ECDH", namedCurve: "P-256" };

// ------------------------------------------------------------------ bytes

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64(text, expectLen) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("not base64url");
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  if (expectLen !== undefined && out.length !== expectLen) throw new Error("wrong length");
  return out;
}

// ------------------------------------------------------------------ AES-GCM

async function aesKey(raw, usages = ["encrypt", "decrypt"]) {
  return subtle().importKey("raw", raw, { name: "AES-GCM" }, false, usages);
}
async function seal(key, plain, aad) {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, ...(aad ? { additionalData: te.encode(aad) } : {}) }, key, plain));
  return { iv: b64(iv), ct: b64(ct) };
}
async function open(key, box, aad) {
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: unb64(box.iv, 12), ...(aad ? { additionalData: te.encode(aad) } : {}) }, key, unb64(box.ct)));
}

async function passwordKey(password, salt, iter) {
  const base = await subtle().importKey("raw", te.encode(String(password).normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, 256);
  return aesKey(new Uint8Array(bits));
}
async function hkdf(secret, salt, info, length = 32) {
  const base = await subtle().importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: te.encode(info) }, base, length * 8));
}

// ------------------------------------------------------------------ the logbook key

/** The id of a public key: the first 8 bytes of its SHA-256, in hex. */
async function keyId(publicKeyB64) {
  const h = new Uint8Array(await subtle().digest("SHA-256", unb64(publicKeyB64, 65)));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function wordlist(lang) {
  const w = wordlists[lang];
  if (!w) throw new Error(`word list ${lang} missing`); // never a silent fall back to another language
  return w;
}
function recoveryWords(entropy, lang) {
  return Mnemonic.fromEntropy(entropy, null, wordlist(lang)).phrase;
}
/** 24 words of either list → the 32 bytes, or null. Spaces, case and accents are forgiven. */
function recoveryEntropy(words) {
  const phrase = String(words || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().split(/\s+/).join(" ");
  for (const lang of ["it", "en"]) {
    try {
      const m = Mnemonic.fromPhrase(phrase, null, wordlist(lang));
      const e = getBytes(m.entropy);
      if (e.length === 32) return { entropy: e, lang };
    } catch { /* not this list */ }
  }
  return null;
}
async function recoveryKey(entropy) {
  return aesKey(await hkdf(entropy, te.encode("cartrace:recovery:v1"), KIND));
}

/**
 * A new logbook key: { record (to store with /api/keys), privateKey (CryptoKey), publicKey (base64url), words (the
 * recovery code, to show the owner once) }.
 */
async function createLogbookKey(password, { lang = "it", iter = PBKDF2_ITER } = {}) {
  if (String(password || "").length < 10) throw new Error("password: at least 10 characters");
  const pair = await subtle().generateKey(EC, true, ["deriveBits"]);
  const pkcs8 = new Uint8Array(await subtle().exportKey("pkcs8", pair.privateKey));
  const publicKey = b64(new Uint8Array(await subtle().exportKey("raw", pair.publicKey)));
  const salt = rand(16);
  const entropy = rand(32);
  const record = {
    v: 1,
    kind: KIND,
    publicKey,
    created: new Date().toISOString(),
    password: { kdf: "PBKDF2-SHA256", iter, salt: b64(salt), ...(await seal(await passwordKey(password, salt, iter), pkcs8, `${KIND}:password`)) },
    recovery: { lang, ...(await seal(await recoveryKey(entropy), pkcs8, `${KIND}:recovery`)) },
  };
  pkcs8.fill(0);
  const privateKey = await importPrivate(record, await subtle().exportKey("pkcs8", pair.privateKey));
  return { record, privateKey, publicKey, words: recoveryWords(entropy, lang) };
}

async function importPrivate(record, pkcs8) {
  const key = await subtle().importKey("pkcs8", pkcs8, EC, false, ["deriveBits"]);
  // The opened key must be the record's: its public key is checked by deriving with it.
  const check = await subtle().generateKey(EC, true, ["deriveBits"]);
  const pub = await subtle().importKey("raw", unb64(record.publicKey, 65), EC, false, []);
  const a = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: check.publicKey }, key, 256));
  const b = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: pub }, check.privateKey, 256));
  if (a.some((x, i) => x !== b[i])) throw new Error("the key does not match this record");
  return key;
}

function checkRecord(record) {
  if (!record || record.v !== 1 || record.kind !== KIND || !record.password || !record.recovery) throw new Error("not a CarTrace logbook key");
  unb64(record.publicKey, 65);
}

/** The private key from the password, or an error "wrong_password". */
async function unlockWithPassword(record, password) {
  checkRecord(record);
  const p = record.password;
  let pkcs8;
  try { pkcs8 = await open(await passwordKey(password, unb64(p.salt, 16), p.iter), p, `${KIND}:password`); } catch { throw new Error("wrong_password"); }
  try { return await importPrivate(record, pkcs8); } finally { pkcs8.fill(0); }
}

/** The private key from the recovery code's 24 words, or an error "wrong_recovery". */
async function unlockWithRecovery(record, words) {
  checkRecord(record);
  const r = recoveryEntropy(words);
  if (!r) throw new Error("wrong_recovery");
  let pkcs8;
  try { pkcs8 = await open(await recoveryKey(r.entropy), record.recovery, `${KIND}:recovery`); } catch { throw new Error("wrong_recovery"); }
  try { return await importPrivate(record, pkcs8); } finally { pkcs8.fill(0); }
}

/**
 * A new password: the record again with a new password wrap (same key, same recovery code). Needs the key opened
 * with the old password or the recovery code, and the record's private key bytes, so it is done right after opening.
 */
async function changePassword(record, oldSecret, newPassword, { iter = PBKDF2_ITER } = {}) {
  checkRecord(record);
  if (String(newPassword || "").length < 10) throw new Error("password: at least 10 characters");
  let pkcs8 = null;
  try { pkcs8 = await open(await passwordKey(oldSecret, unb64(record.password.salt, 16), record.password.iter), record.password, `${KIND}:password`); } catch { /* not the password */ }
  if (!pkcs8) {
    const r = recoveryEntropy(oldSecret);
    if (r) try { pkcs8 = await open(await recoveryKey(r.entropy), record.recovery, `${KIND}:recovery`); } catch { /* not the code */ }
  }
  if (!pkcs8) throw new Error("wrong_password");
  try {
    await importPrivate(record, pkcs8);
    const salt = rand(16);
    return { ...record, password: { kdf: "PBKDF2-SHA256", iter, salt: b64(salt), ...(await seal(await passwordKey(newPassword, salt, iter), pkcs8, `${KIND}:password`)) } };
  } finally { pkcs8.fill(0); }
}

// ------------------------------------------------------------------ car keys and wraps

const newCarKey = () => rand(32);

/** The car key `raw` wrapped for the public key `to` (base64url, raw P-256): { kid, epk, iv, ct }. */
async function wrapFor(to, raw) {
  const kid = await keyId(to);
  const eph = await subtle().generateKey(EC, true, ["deriveBits"]);
  const pub = await subtle().importKey("raw", unb64(to, 65), EC, false, []);
  const z = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: pub }, eph.privateKey, 256));
  const epk = b64(new Uint8Array(await subtle().exportKey("raw", eph.publicKey)));
  const k = await aesKey(await hkdf(z, te.encode(epk), `${WRAP_INFO}:${kid}`));
  z.fill(0);
  return { kid, epk, ...(await seal(k, raw, `${WRAP_INFO}:${kid}`)) };
}

/** The key wrapped for our key pair, among `keys`, or null when none is for us. */
async function unwrapMine(keys, privateKey, publicKey) {
  const kid = await keyId(publicKey);
  const w = (keys || []).find((x) => x && x.kid === kid);
  if (!w) return null;
  const epk = await subtle().importKey("raw", unb64(w.epk, 65), EC, false, []);
  const z = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: epk }, privateKey, 256));
  const k = await aesKey(await hkdf(z, te.encode(w.epk), `${WRAP_INFO}:${kid}`));
  z.fill(0);
  return open(k, w, `${WRAP_INFO}:${kid}`);
}

// ------------------------------------------------------------------ encrypted files

/**
 * An encrypted file for /api/files (purpose "data"): `obj` as JSON under the key `raw` named `kid` (e.g. "car:1"),
 * with `keys` (the car key wrapped for its holders) in a car's details. Returns the file's bytes.
 */
async function encryptFile(raw, kid, obj, keys) {
  if (!/^[A-Za-z0-9:_.-]{1,64}$/.test(kid)) throw new Error("kid");
  if (keys && (!Array.isArray(keys) || keys.length > MAX_KEYS)) throw new Error("keys");
  const box = await seal(await aesKey(raw), te.encode(JSON.stringify(obj)), `cartrace:v1:${kid}`);
  return te.encode(JSON.stringify({ v: 1, alg: "A256GCM", kid, ...box, ...(keys ? { keys } : {}) }));
}

function parseFile(bytes) {
  const f = JSON.parse(typeof bytes === "string" ? bytes : td.decode(bytes));
  if (!f || f.v !== 1 || f.alg !== "A256GCM" || typeof f.kid !== "string") throw new Error("not a CarTrace file");
  return f;
}

async function decryptFile(raw, bytes) {
  const f = parseFile(bytes);
  return JSON.parse(td.decode(await open(await aesKey(raw), f, `cartrace:v1:${f.kid}`)));
}

/**
 * An encrypted photo or document for /api/files (purpose "file"): "CTF1" + 12-byte IV + AES-256-GCM of the bytes,
 * bound to the car key's name (`cartrace:v1:<kid>:file`). The entry that lists it names the key.
 */
async function encryptBlob(raw, kid, bytes) {
  if (!/^[A-Za-z0-9:_.-]{1,64}$/.test(kid)) throw new Error("kid");
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: te.encode(`cartrace:v1:${kid}:file`) }, await aesKey(raw), bytes));
  const out = new Uint8Array(4 + 12 + ct.length);
  out.set(te.encode("CTF1"), 0); out.set(iv, 4); out.set(ct, 16);
  return out;
}
async function decryptBlob(raw, kid, bytes) {
  if (bytes.length < 32 || td.decode(bytes.subarray(0, 4)) !== "CTF1") throw new Error("not a CarTrace file");
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: bytes.subarray(4, 16), additionalData: te.encode(`cartrace:v1:${kid}:file`) }, await aesKey(raw), bytes.subarray(16)));
}

// ------------------------------------------------------------------ the mileage seal and the file's fingerprint

const newSalt = () => hexlify(rand(32));
/** keccak256(abi.encodePacked(uint256 km, bytes32 salt)), as the vehicle registry's entries carry (§4.7). */
const kmCommitment = (km, salt) => solidityPackedKeccak256(["uint256", "bytes32"], [BigInt(km), salt]);
const fileHash = (bytes) => keccak256(bytes);

module.exports = {
  PBKDF2_ITER, MAX_KEYS, b64, unb64, keyId,
  createLogbookKey, unlockWithPassword, unlockWithRecovery, changePassword, recoveryEntropy,
  newCarKey, wrapFor, unwrapMine, encryptFile, decryptFile, parseFile, encryptBlob, decryptBlob,
  newSalt, kmCommitment, fileHash,
};
