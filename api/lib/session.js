"use strict";
// Sign-in (docs/DESIGN.md §11.3): an EIP-4361 message with CarTrace's declared statement, signed once by the
// account (personal_sign through the ChainIntegrate Account, checked with ERC-1271 on the account), then a session
// of at most 7 days in an HttpOnly cookie, so that the uploads need no other signature.
//
// No state for a challenge: the server answers the message with a ticket (HMAC of the message and its expiry);
// the signed message must be exactly that one. Each message's nonce is accepted once (kept until it expires).
// The session itself is a signed cookie: { account, key, admin, exp }.
const crypto = require("crypto");
const { ethers } = require("ethers");

const STATEMENT = "Sign in to CarTrace.";
const CHALLENGE_MS = 10 * 60 * 1000;
const SESSION_MS = 7 * 24 * 3600 * 1000;
const COOKIE = "ct_session";

function hmac(key, label, data) {
  return crypto.createHmac("sha256", key).update(label + "\n" + data).digest("base64url");
}

/** The EIP-4361 message for `address` and its ticket. */
function challenge({ key, domain, origin, chainId, address, now = Date.now() }) {
  const account = ethers.getAddress(address);
  const nonce = crypto.randomBytes(12).toString("hex");
  const issued = new Date(now).toISOString();
  const expires = new Date(now + SESSION_MS).toISOString();
  const message = [
    `${domain} wants you to sign in with your Ethereum account:`,
    account,
    "",
    STATEMENT,
    "",
    `URI: ${origin}`,
    "Version: 1",
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issued}`,
    `Expiration Time: ${expires}`,
  ].join("\n");
  const signBefore = now + CHALLENGE_MS;
  return { message, ticket: `${signBefore}.${hmac(key, "challenge", signBefore + "\n" + message)}` };
}

/** Parses the fields CarTrace writes; null when the message is not one of its own. */
function parse(message) {
  const lines = String(message).split("\n");
  if (lines.length !== 11 || lines[2] !== "" || lines[3] !== STATEMENT || lines[4] !== "") return null;
  const m = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0]);
  const field = (i, name) => (lines[i].startsWith(name + ": ") ? lines[i].slice(name.length + 2) : null);
  if (!m || !ethers.isAddress(lines[1])) return null;
  const out = { domain: m[1], address: ethers.getAddress(lines[1]), uri: field(5, "URI"), version: field(6, "Version"), chainId: field(7, "Chain ID"), nonce: field(8, "Nonce"), issued: field(9, "Issued At"), expires: field(10, "Expiration Time") };
  return Object.values(out).every((v) => v !== null) ? out : null;
}

/**
 * Checks a signed sign-in: the ticket, the fields, the nonce not used, the signature valid for the account
 * (ERC-1271). Returns { account, key, expires } or throws an error with `.code`.
 */
async function verify({ key, domain, origin, chainId, message, ticket, signature, isValidSignature, usedNonces, now = Date.now() }) {
  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  const [before, mac] = String(ticket || "").split(".");
  const expected = hmac(key, "challenge", before + "\n" + message);
  if (!mac || mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) fail("bad_ticket");
  if (!(Number(before) > now)) fail("challenge_expired");
  const p = parse(message);
  if (!p || p.domain !== domain || p.uri !== origin || p.version !== "1" || p.chainId !== String(chainId)) fail("bad_message");
  const expires = Date.parse(p.expires);
  if (!(expires > now) || expires - Date.parse(p.issued) > SESSION_MS) fail("bad_message");
  if (usedNonces.has(p.nonce)) fail("used");
  if (!/^0x[0-9a-fA-F]{130}$/.test(String(signature || ""))) fail("bad_signature");
  const hash = ethers.hashMessage(message);
  if (!(await isValidSignature(p.address, hash, signature))) fail("bad_signature");
  usedNonces.set(p.nonce, expires);
  // The key that signed: for an account, one of its keys (ERC-1271 has just accepted it).
  const signer = ethers.recoverAddress(hash, signature);
  return { account: p.address, key: signer, expires };
}

function cookieValue(key, session) {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${body}.${hmac(key, "session", body)}`;
}

function readCookie(key, header, now = Date.now()) {
  const pair = String(header || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!pair) return null;
  const [body, mac] = pair.slice(COOKIE.length + 1).split(".");
  if (!body || !mac) return null;
  const expected = hmac(key, "session", body);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  let s;
  try { s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
  return s && s.exp > now && ethers.isAddress(s.account) ? s : null;
}

function setCookie(key, session) {
  const maxAge = Math.max(0, Math.floor((session.exp - Date.now()) / 1000));
  return `${COOKIE}=${cookieValue(key, session)}; Path=/api/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
const clearCookie = () => `${COOKIE}=; Path=/api/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** Nonces of accepted sign-ins, until their message expires. */
function nonceStore() {
  const m = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, exp] of m) if (exp <= now) m.delete(k); }, 600000).unref();
  return m;
}

module.exports = { STATEMENT, challenge, parse, verify, setCookie, clearCookie, readCookie, nonceStore, COOKIE };
