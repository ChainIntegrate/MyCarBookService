"use strict";
// The VIN's anonymous code (docs/DESIGN.md §4.1): vehicleId = HMAC-SHA256(serviceKey, "cartrace:vehicle:v1:" + VIN).
// Same VIN, same code, for every owner and business; without the service key nobody goes from a VIN to a history.
// The VIN is never logged, never stored.
const crypto = require("crypto");

const ALLOWED = /^[A-HJ-NPR-Z0-9]{17}$/; // ISO 3779: no I, O, Q
const VALUES = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** Upper case, without spaces, dots and dashes; null when it is not 17 valid characters. */
function normalizeVin(text) {
  const v = String(text || "").toUpperCase().replace(/[\s.\-]/g, "");
  return ALLOWED.test(v) ? v : null;
}

/**
 * The North American check digit (position 9). European VINs often have none: "mismatch" is only a warning the
 * app shows ("check the VIN"), never a refusal.
 */
function checkDigit(vin) {
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = vin[i];
    sum += (/\d/.test(c) ? Number(c) : VALUES[c]) * WEIGHTS[i];
  }
  const r = sum % 11;
  return (r === 10 ? "X" : String(r)) === vin[8] ? "ok" : "mismatch";
}

function vehicleId(serviceKey, vin) {
  return "0x" + crypto.createHmac("sha256", serviceKey).update("cartrace:vehicle:v1:" + vin).digest("hex");
}

module.exports = { normalizeVin, checkDigit, vehicleId };
