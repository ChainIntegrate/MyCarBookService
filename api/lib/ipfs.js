"use strict";
// Kubo's /api/v0/add on ChainIntegrate's node (pinned, CID version 0 as the other ChainIntegrate projects), and
// the journal of what CarTrace pinned (for the daily pin check and the clean-up of files never used).
const fs = require("fs");
const path = require("path");

function createIpfs({ apiUrl, auth, fetchImpl = fetch }) {
  return async function add(bytes, name) {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "application/octet-stream" }), name);
    const res = await fetchImpl(`${apiUrl.replace(/\/+$/, "")}/api/v0/add?pin=true&cid-version=0`, {
      method: "POST", headers: auth ? { Authorization: auth } : {}, body: form, signal: AbortSignal.timeout(60000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`IPFS add: ${res.status} ${text.slice(0, 120)}`);
    return JSON.parse(text.trim().split("\n").pop()).Hash;
  };
}

function createLedger(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "pins.jsonl");
  return { append: (entry) => fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n", { mode: 0o600 }) };
}

module.exports = { createIpfs, createLedger };
