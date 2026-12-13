"use strict";
// Pure helpers of the operator page (no network): roles, dates and the LSP12IssuedAssets[] entry that
// adds an asset to ChainIntegrate's Universal Profile. Shared with test-site/.

const { concat, dataSlice, getAddress, keccak256, toBeHex, toUtf8Bytes, toUtf8String, zeroPadValue } = require("ethers");

const LSP12_ARRAY_KEY = "0x7c8c3416d6cda87cd42c71ea1843df28ac4850354f988d55ee2eaa47b6dc05cd";
const LSP12_MAP_PREFIX = "0x74ac2555c10b9349e78f0000";
const INTERFACE_LSP8 = "0x3a271706";
const INTERFACE_LSP0 = "0x24871b3d";

/** `LSP12IssuedAssetsMap:<asset>`: non-empty when the asset is listed. */
function lsp12MapKey(asset) {
  return concat([LSP12_MAP_PREFIX, getAddress(asset)]).toLowerCase();
}

/**
 * The keys and values to append `asset` to LSP12IssuedAssets[], given the array's current length value
 * (as returned by getData: "0x" when the array is empty).
 */
function lsp12Append(lengthValue, asset, interfaceId = INTERFACE_LSP8) {
  const length = !lengthValue || lengthValue === "0x" ? 0n : BigInt(lengthValue);
  const index = zeroPadValue(toBeHex(length), 16);
  return {
    keys: [LSP12_ARRAY_KEY, concat([dataSlice(LSP12_ARRAY_KEY, 0, 16), index]).toLowerCase(), lsp12MapKey(asset)],
    values: [zeroPadValue(toBeHex(length + 1n), 16), getAddress(asset), concat([interfaceId, index])],
  };
}

const LSP4_METADATA_KEY = "0x9afb95cacc9f95858ec44aa8c3b685511002e30ae54415823f406128b85b238e";
// LSP2 hash methods: the JSON file uses keccak256(utf8), as MyCarBook does (the hash is the same as over
// its bytes); both are accepted when reading.
const KECCAK_UTF8 = "0x6f357c6a";
const KECCAK_BYTES = "0x8019f9b1";

/** VerifiableURI (LSP2) of a JSON file: 0x0000 + keccak256(utf8) + 0x0020 + keccak256 of its exact bytes + the URL. */
function encodeVerifiableUri(url, fileBytes) {
  return concat(["0x0000", KECCAK_UTF8, "0x0020", keccak256(fileBytes), toUtf8Bytes(url)]).toLowerCase();
}

/** → { hash, url } or null when the value is not a keccak256 VerifiableURI. */
function decodeVerifiableUri(value) {
  if (!value || value.length < 2 + 2 * 41) return null;
  const method = dataSlice(value, 2, 6);
  if (dataSlice(value, 0, 2) !== "0x0000" || (method !== KECCAK_UTF8 && method !== KECCAK_BYTES) || dataSlice(value, 6, 8) !== "0x0020") return null;
  try { return { hash: dataSlice(value, 8, 40), url: toUtf8String(dataSlice(value, 40)) }; } catch { return null; }
}

/** "ipfs://<cid>" → the CID when it looks like one (letters and digits only), else null. */
function ipfsCid(url) {
  const m = /^ipfs:\/\/([A-Za-z0-9]{46,100})$/.exec(String(url || "").trim());
  return m ? m[1] : null;
}

const ROLES = {
  1: { it: "Officina", en: "Workshop" },
  2: { it: "Carrozzeria", en: "Body shop" },
  3: { it: "Gommista", en: "Tyre shop" },
  4: { it: "Concessionario", en: "Dealer" },
  5: { it: "Casa auto", en: "Manufacturer" },
  6: { it: "Flotta", en: "Fleet" },
  7: { it: "Centro revisione", en: "Inspection centre" },
};

/** "2027-12-13" (a date input) → the end of that day, local time, in seconds. */
function endOfDay(dateText) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText || "");
  if (!m) return null;
  return Math.floor(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime() / 1000);
}

/** Seconds → "2027-12-13" for a date input. */
function dateInput(seconds) {
  const d = new Date(Number(seconds) * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** One year after `from` (seconds), same day. */
function plusOneYear(from) {
  const d = new Date(Number(from) * 1000);
  d.setFullYear(d.getFullYear() + 1);
  return Math.floor(d.getTime() / 1000);
}

module.exports = { LSP4_METADATA_KEY, encodeVerifiableUri, decodeVerifiableUri, ipfsCid, LSP12_ARRAY_KEY, LSP12_MAP_PREFIX, INTERFACE_LSP8, INTERFACE_LSP0, lsp12MapKey, lsp12Append, ROLES, endOfDay, dateInput, plusOneYear };
