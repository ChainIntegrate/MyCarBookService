"use strict";
// ./config.json, or the file named by CARTRACE_API_CONFIG (see config.example.json). Secrets live in their own
// files, readable by the service only: the VIN key (critical: without it no VIN finds its history again; backed up
// off the server), the sessions' key, CarTrace's key for the account service, the IPFS node's authorization.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

function loadConfig(file = process.env.CARTRACE_API_CONFIG || path.join(__dirname, "..", "config.json")) {
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  const base = path.dirname(file);
  const abs = (p) => (path.isAbsolute(p) ? p : path.join(base, p));
  const secret = (p, what, min = 32) => {
    const v = fs.readFileSync(abs(p), "utf8").trim();
    if (v.length < min) throw new Error(`config: ${what} (${p}) is shorter than ${min} characters`);
    return v;
  };
  // rpcFile: a file holding the URL of ChainIntegrate's node (https://rpc.chainintegrate.it/rpc/<key>: the key is
  // CarTrace's own, so it stays out of the configuration and of every page); else "rpc".
  if (c.rpcFile) c.rpc = secret(c.rpcFile, "rpcFile", 8);
  for (const k of ["rpc", "chainId", "factory", "vehicleRegistry", "ipfsApi", "vinKeyFile", "sessionKeyFile", "accountCheck", "dataDir"]) {
    if (c[k] === undefined) throw new Error(`config: ${k} is missing`);
  }
  for (const k of ["factory", "vehicleRegistry"]) if (!ethers.isAddress(c[k])) throw new Error(`config: ${k} is not an address`);
  const origin = String(c.origin || "https://cartrace.chainintegrate.it").replace(/\/+$/, "");
  return {
    rpc: c.rpc, chainId: Number(c.chainId),
    factory: ethers.getAddress(c.factory), vehicleRegistry: ethers.getAddress(c.vehicleRegistry),
    origin, domain: new URL(origin).host,
    host: c.host || "127.0.0.1", port: Number(c.port || 8820),
    ipfsApi: c.ipfsApi, ipfsAuth: c.ipfsAuthFile ? secret(c.ipfsAuthFile, "ipfsAuthFile", 1) : null,
    vinKey: Buffer.from(secret(c.vinKeyFile, "vinKeyFile", 64), "hex"),
    sessionKey: secret(c.sessionKeyFile, "sessionKeyFile"),
    accountCheck: { url: c.accountCheck.url || "https://account.chainintegrate.it/api/account/check", key: secret(c.accountCheck.keyFile, "accountCheck.keyFile") },
    dataDir: abs(c.dataDir),
    // LUKSO's profile index, to find an account by name (lib/profiles.js).
    profileIndex: c.profileIndex || "https://envio.lukso-mainnet.universal.tech/v1/graphql",
    limits: {
      perIpPerMinute: 60, // everything but /api/rpc
      rpcPerIpPerMinute: 300, // /api/rpc, the pages' readings: two devices of one home share an address
      carLimit: 10, // private owners (docs/DESIGN.md §11.4)
      vehicleIdPerDay: { owner: 20, business: 500 },
      invitesPerDay: 20, // people let in to use a car, or changed
      uploadsPerDay: { owner: 60, business: 1000, operator: 500 },
      uploadBytesPerDay: { owner: 50e6, business: 1e9, operator: 5e8 },
      ...(c.limits || {}),
    },
  };
}

module.exports = { loadConfig };
