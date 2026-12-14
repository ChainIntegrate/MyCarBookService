"use strict";
// What may be stored on ChainIntegrate's node through CarTrace: only encrypted content (docs/DESIGN.md §4.5).
//
// - "data": an encrypted JSON envelope (vehicle record, entry, service record, share), at most 64 KB, with exactly
//   these fields: { v: 1, alg: "A256GCM", iv: 12 bytes, ct: at least 16 bytes, kid?: the key's reference }, binary
//   fields in base64url. Any other field is refused, so that nothing travels in clear next to the ciphertext.
// - "file": an encrypted photo or document, at most 5 MB: "CTF1" + 12-byte IV + ciphertext (at least 16 bytes). The
//   app re-encodes photos (no EXIF, no position) before encrypting them.
const MAX_DATA = 64 * 1024;
const MAX_FILE = 5 * 1024 * 1024;
const B64URL = /^[A-Za-z0-9_-]+$/;
const FILE_MAGIC = Buffer.from("CTF1", "latin1");

const b64urlBytes = (s) => (typeof s === "string" && B64URL.test(s) ? Buffer.from(s, "base64url") : null);

/** → { ok: true, bytes } or { ok: false, problem } */
function checkPayload(purpose, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) return { ok: false, problem: "empty" };
  if (purpose === "data") {
    if (bytes.length > MAX_DATA) return { ok: false, problem: "too_large" };
    let o;
    try { o = JSON.parse(bytes.toString("utf8")); } catch { return { ok: false, problem: "not_json" }; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, problem: "not_an_envelope" };
    const extra = Object.keys(o).filter((k) => !["v", "alg", "iv", "ct", "kid"].includes(k));
    if (extra.length) return { ok: false, problem: "fields" };
    if (o.v !== 1 || o.alg !== "A256GCM") return { ok: false, problem: "version" };
    const iv = b64urlBytes(o.iv), ct = b64urlBytes(o.ct);
    if (!iv || iv.length !== 12 || !ct || ct.length < 16) return { ok: false, problem: "ciphertext" };
    if (o.kid !== undefined && !(typeof o.kid === "string" && /^[A-Za-z0-9:_.-]{1,64}$/.test(o.kid))) return { ok: false, problem: "kid" };
    return { ok: true, bytes };
  }
  if (purpose === "file") {
    if (bytes.length > MAX_FILE) return { ok: false, problem: "too_large" };
    if (bytes.length < 4 + 12 + 16 || !bytes.subarray(0, 4).equals(FILE_MAGIC)) return { ok: false, problem: "not_encrypted" };
    return { ok: true, bytes };
  }
  return { ok: false, problem: "purpose" };
}

module.exports = { checkPayload, MAX_DATA, MAX_FILE };
