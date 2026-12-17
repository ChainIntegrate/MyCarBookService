"use strict";
// What may be stored on ChainIntegrate's node through CarTrace: only encrypted content (docs/DESIGN.md §4.5).
//
// - "data": an encrypted JSON envelope (vehicle record, entry, service record, share), at most 64 KB, with exactly
//   these fields: { v: 1, alg: "A256GCM", iv: 12 bytes, ct: at least 16 bytes, kid?: the key's reference, keys?: at
//   most 8 wrapped keys { kid, epk: 65 bytes, iv: 12 bytes, ct: 48 bytes } } (docs/DESIGN.md §5.6), binary fields in
//   base64url. Any other field is refused, so that nothing travels in clear next to the ciphertext.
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
    const extra = Object.keys(o).filter((k) => !["v", "alg", "iv", "ct", "kid", "keys"].includes(k));
    if (extra.length) return { ok: false, problem: "fields" };
    if (o.v !== 1 || o.alg !== "A256GCM") return { ok: false, problem: "version" };
    const iv = b64urlBytes(o.iv), ct = b64urlBytes(o.ct);
    if (!iv || iv.length !== 12 || !ct || ct.length < 16) return { ok: false, problem: "ciphertext" };
    if (o.kid !== undefined && !(typeof o.kid === "string" && /^[A-Za-z0-9:_.-]{1,64}$/.test(o.kid))) return { ok: false, problem: "kid" };
    if (o.keys !== undefined) {
      if (!Array.isArray(o.keys) || o.keys.length === 0 || o.keys.length > 8) return { ok: false, problem: "keys" };
      for (const w of o.keys) {
        if (!w || typeof w !== "object" || Object.keys(w).sort().join() !== "ct,epk,iv,kid") return { ok: false, problem: "keys" };
        const epk = b64urlBytes(w.epk), wiv = b64urlBytes(w.iv), wct = b64urlBytes(w.ct);
        if (!/^[0-9a-f]{16}$/.test(String(w.kid)) || !epk || epk.length !== 65 || !wiv || wiv.length !== 12 || !wct || wct.length !== 48) return { ok: false, problem: "keys" };
      }
    }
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
