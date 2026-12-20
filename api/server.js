#!/usr/bin/env node
"use strict";
// CarTrace's /api/ on the server: node server.js (systemd: cartrace-api.service), behind nginx at /api/.
const { ethers } = require("ethers");
const { loadConfig } = require("./lib/config");
const { createApp } = require("./lib/app");
const { createChain } = require("./lib/chain");
const { createAccountCheck } = require("./lib/accounts");
const { createIpfs, createLedger } = require("./lib/ipfs");
const { createProfiles } = require("./lib/profiles");
const { redactor } = require("./lib/redact");

const config = loadConfig();
const provider = new ethers.JsonRpcProvider(config.rpc, config.chainId, { staticNetwork: true });
const app = createApp({
  config,
  chain: createChain({ provider, factory: config.factory, vehicleRegistry: config.vehicleRegistry }),
  isAccount: createAccountCheck(config.accountCheck),
  ipfsAdd: createIpfs({ apiUrl: config.ipfsApi, auth: config.ipfsAuth }),
  ledger: createLedger(config.dataDir),
  profiles: createProfiles({ url: config.profileIndex }),
});
(async () => {
  const id = Number((await provider.getNetwork()).chainId);
  if (id !== config.chainId) { console.error(`the node answers chain ${id}, not ${config.chainId}`); process.exit(1); }
  app.server().listen(config.port, config.host, () => console.log(`cartrace-api: chain ${config.chainId}, http://${config.host}:${config.port}/api/`));
})().catch((e) => { console.error(redactor(config.rpc)(e.message)); process.exit(1); });
