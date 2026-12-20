#!/usr/bin/env node
"use strict";
// CarTrace's relayer: sends the operations that businesses sign for their registers (records, record keys,
// certified cars, staff phones, handovers) and pays the gas on LUKSO with its own key, as GasTrace's relayer
// does for its registers (docs/DESIGN.md §7, §11.2 #4).
//
//   node relay.js new-key <file>                 create the relayer's key file (prints its address)
//   node relay.js serve --config <config.json>   run the service (behind nginx at /relay/)
//
// The key has no power on any register: it is neither an owner nor an operator anywhere, it only pays the gas.
// Every operation carries the signature of the register's owner (an administrator key of its account) or of an
// authorized staff phone, which the register itself checks. See relay/README.md.

const fs = require("fs");
const http = require("http");
const path = require("path");
const { Wallet, JsonRpcProvider, Contract, AbiCoder, getAddress, isAddress, keccak256, formatEther, parseEther } = require("ethers");

const REGISTRY_ABI = require("./abi/ServiceRegistry.json");
const FACTORY_ABI = require("./abi/ServiceRegistryFactory.json");
const { redactor } = require("./redact");
const { createAccountCheck } = require("./accounts");

// What may be sent, with the position of the signature (always last) and of the signer when there is one.
// setDataSigned is left out until the business area's data keys are fixed (then: a closed list of keys).
// project: the register's account must have CarTrace among its projects (the account service); cancelling and
// handing the register over stay open to every owner.
const METHODS = {
  recordService: { signer: 1, active: true, project: true },
  shareRecordKey: { signer: 2, project: true },
  issueVehicle: { signer: 3, active: true, issuer: true, project: true },
  cancelNoncesSigned: { by: 2 },
  setOperatorSigned: { project: true },
  transferOwnershipSigned: {},
  cancelOwnershipTransferSigned: {},
  acceptOwnershipSigned: {},
};
const ISSUER_ROLES = [4, 5]; // dealer, manufacturer (contracts/service/ServiceRoles.sol)

const DEFAULT_LIMITS = {
  perIpPerMinute: 20,
  perRegistryPerDay: 300,
  perDay: 3000, // the whole service
  maxRefBytes: 512, // contentRef, recordRef
  maxWrapBytes: 1024, // a record key wrapped for a holder
  maxNonces: 50,
  maxBodyBytes: 64 * 1024,
  gasLimitCap: 3000000,
};

class Refused extends Error {
  constructor(message, status = 400, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

let log = (...a) => console.log(new Date().toISOString(), ...a);

// ------------------------------------------------------------------------------------------------
// Configuration and key
// ------------------------------------------------------------------------------------------------

function loadConfig(file) {
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  if (c.rpcFile) c.rpc = fs.readFileSync(c.rpcFile, "utf8").trim();
  if (!c.rpc || !c.factory || !c.chainId || !c.keyFile) throw new Error("config: rpc (or rpcFile), chainId, factory and keyFile are required");
  c.listen = { host: "127.0.0.1", port: 8821, ...(c.listen || {}) };
  c.allowedOrigins = c.allowedOrigins || [];
  c.limits = { ...DEFAULT_LIMITS, ...(c.limits || {}) };
  c.minBalanceWarn = c.minBalanceWarn || "0.5";
  if (c.stateFile === undefined) c.stateFile = "/var/lib/cartrace-relay/journal.json";
  return c;
}

function loadKey(file) {
  return new Wallet(loadKey.secret(file));
}
/** A secret file's content: only its owner may read it. */
loadKey.secret = (file) => {
  if (!file) throw new Error("config: a key file is missing");
  const st = fs.statSync(file);
  if (st.mode & 0o077) throw new Error(`${file} is readable by other users: chmod 600 it`);
  return fs.readFileSync(file, "utf8").trim();
};

// ------------------------------------------------------------------------------------------------
// The service
// ------------------------------------------------------------------------------------------------

/**
 * `wallet` is connected to `provider`; `sendMail({ to?, subject, text })` sends an e-mail (to ChainIntegrate
 * when `to` is missing), or is null without SMTP settings; `checkAccount(address)` answers { account, cartrace }
 * from the account service (accounts.js), or is null without config.accountCheck.
 */
function createRelayer({ provider, wallet, config, sendMail = null, logger = null, checkAccount = null }) {
  // Nothing logged or answered may carry the node's URL and key (ethers writes the request URL into its errors).
  const hide = redactor(config.rpc);
  const baseLog = logger || ((...a) => console.log(new Date().toISOString(), ...a));
  log = (...a) => baseLog(...a.map(hide));
  const limits = { ...DEFAULT_LIMITS, ...(config.limits || {}) };
  const allowedOrigins = config.allowedOrigins || [];
  const factory = new Contract(config.factory, FACTORY_ABI, provider);
  const iface = new Contract(config.factory, REGISTRY_ABI).interface;
  const knownRegistries = new Set();
  const notRegistries = new Map();
  const byOperation = new Map(); // keccak256(signature) -> hash
  const txs = new Map(); // hash -> { state, blockNumber?, registry, method }
  const sentAt = new Map();
  const ipHits = new Map();
  const day = new Map(); // "<registry or *>|<day>" -> count
  let queue = Promise.resolve();
  let lastLowBalanceMail = 0;

  // --- journal: what was sent survives a restart (as GasTrace's, review A07) ---
  const KEEP_MS = 7 * 24 * 3600 * 1000;
  function saveJournal() {
    if (!config.stateFile) return;
    const now = Date.now();
    const ops = [];
    for (const [opKey, hash] of byOperation) {
      const t = txs.get(hash);
      if (!t || now - (sentAt.get(hash) || now) > KEEP_MS) continue;
      ops.push({ opKey, hash, at: sentAt.get(hash) || now, ...t });
    }
    const tmp = `${config.stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, ops, day: [...day] }), { mode: 0o600 });
    fs.renameSync(tmp, config.stateFile);
  }
  function loadJournal() {
    if (!config.stateFile || !fs.existsSync(config.stateFile)) return [];
    let j;
    try { j = JSON.parse(fs.readFileSync(config.stateFile, "utf8")); } catch (e) { log(`journal unreadable (${e.message}): starting empty`); return []; }
    const now = Date.now();
    const resume = [];
    for (const o of j.ops || []) {
      if (now - o.at > KEEP_MS) continue;
      byOperation.set(o.opKey, o.hash);
      txs.set(o.hash, { state: o.state, ...(o.blockNumber ? { blockNumber: o.blockNumber } : {}), registry: o.registry, method: o.method });
      sentAt.set(o.hash, o.at);
      if (o.state === "pending") resume.push(o.hash);
    }
    for (const [k, n] of j.day || []) day.set(k, n);
    return resume;
  }

  // --- checks ---
  function ipLimit(ip) {
    const now = Date.now();
    const hits = (ipHits.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= limits.perIpPerMinute) throw new Refused("too many requests, wait a minute", 429);
    hits.push(now);
    ipHits.set(ip, hits);
    if (ipHits.size > 10000) ipHits.clear();
  }
  const dayKey = (who) => `${who}|${new Date().toISOString().slice(0, 10)}`;
  function checkQuota(registry) {
    if ((day.get(dayKey(registry)) || 0) >= limits.perRegistryPerDay) throw new Refused("this register reached its daily limit of operations", 429);
    if ((day.get(dayKey("*")) || 0) >= limits.perDay) throw new Refused("the service reached its daily limit, try tomorrow", 429);
  }
  function chargeQuota(registry) {
    checkQuota(registry);
    if (day.size > 10000) day.clear();
    for (const k of [dayKey(registry), dayKey("*")]) day.set(k, (day.get(k) || 0) + 1);
  }

  async function checkRegistry(address) {
    if (!isAddress(address)) throw new Refused("registry: not an address");
    const a = getAddress(address);
    if (knownRegistries.has(a)) return a;
    const no = notRegistries.get(a);
    if (no && Date.now() - no < 600000) throw new Refused("registry: not a CarTrace register", 403);
    if (!(await factory.isRegistry(a))) {
      if (notRegistries.size > 10000) notRegistries.clear();
      notRegistries.set(a, Date.now());
      throw new Refused("registry: not a CarTrace register", 403);
    }
    knownRegistries.add(a);
    return a;
  }

  function hexBytes(what, v, max) {
    if (typeof v !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(v)) throw new Refused(`${what}: not hex bytes`);
    if ((v.length - 2) / 2 > max) throw new Refused(`${what}: too large`);
    return v;
  }

  function decodeRevert(e) {
    if (e && e.revert && e.revert.name) return { error: e.revert.name, args: e.revert.args.map(String) };
    const data = e && (e.data || (e.info && e.info.error && e.info.error.data) || (e.error && e.error.data));
    try {
      const parsed = iface.parseError(data);
      if (parsed) return { error: parsed.name, args: parsed.args.map(String) };
    } catch { /* not a register's error */ }
    return { error: e && (e.shortMessage || e.message) ? hide(String(e.shortMessage || e.message)).slice(0, 300) : "reverted" };
  }

  // --- sending: simulated first, then one transaction at a time ---
  async function relay(registry, method, args) {
    const signature = args[args.length - 1];
    const opKey = keccak256(signature);
    if (byOperation.has(opKey)) return { hash: byOperation.get(opKey), repeated: true };
    checkQuota(registry);
    const reg = new Contract(registry, REGISTRY_ABI, wallet);
    const cap = { gasLimit: BigInt(limits.gasLimitCap) };
    let gas = null;
    try {
      await reg[method].staticCall(...args, cap);
      try { gas = await reg[method].estimateGas(...args, cap); } catch { gas = null; }
    } catch (e) {
      const r = decodeRevert(e);
      throw new Refused(`refused by the register: ${r.error}`, 400, r);
    }
    const capGas = BigInt(limits.gasLimitCap);
    const gasLimit = gas === null || (gas * 125n) / 100n > capGas ? capGas : (gas * 125n) / 100n;

    const send = queue.then(async () => {
      if (byOperation.has(opKey)) return byOperation.get(opKey);
      chargeQuota(registry);
      const tx = await reg[method](...args, { gasLimit });
      byOperation.set(opKey, tx.hash);
      txs.set(tx.hash, { state: "pending", registry, method });
      sentAt.set(tx.hash, Date.now());
      if (txs.size > 5000) { const old = txs.keys().next().value; txs.delete(old); sentAt.delete(old); }
      if (byOperation.size > 5000) byOperation.delete(byOperation.keys().next().value);
      saveJournal();
      log(`sent ${method} to ${registry}: ${tx.hash}`);
      follow(tx.hash);
      return tx.hash;
    });
    queue = send.catch(() => {});
    return { hash: await send };
  }

  async function follow(hash) {
    const entry = txs.get(hash);
    if (!entry || entry.state !== "pending") return;
    try {
      let receipt = null;
      const poll = config.receiptPollMs || 2000;
      for (const until = Date.now() + 30 * 60 * 1000; !receipt; ) {
        receipt = await provider.getTransactionReceipt(hash);
        if (!receipt) {
          if (Date.now() > until) throw new Error("no receipt after 30 minutes");
          await new Promise((r) => setTimeout(r, poll));
        }
      }
      entry.state = receipt.status === 1 ? "confirmed" : "failed";
      entry.blockNumber = receipt.blockNumber;
      log(`${hash} ${entry.state} in block ${receipt.blockNumber}, gas ${receipt.gasUsed}`);
    } catch (e) {
      log(`${hash}: no receipt yet (${e.shortMessage || e.message})`);
      return;
    }
    saveJournal();
    checkBalance().catch(() => {});
  }

  async function checkBalance() {
    const balance = await provider.getBalance(wallet.address);
    if (balance >= parseEther(String(config.minBalanceWarn))) return false;
    log(`WARNING: relayer balance ${formatEther(balance)} LYX, below ${config.minBalanceWarn}`);
    if (sendMail && Date.now() - lastLowBalanceMail > 24 * 3600 * 1000) {
      lastLowBalanceMail = Date.now();
      await sendMail({
        subject: "CarTrace relayer: low balance",
        text: `The CarTrace relayer ${wallet.address} has ${formatEther(balance)} LYX, below ${config.minBalanceWarn}. Top it up on LUKSO.`,
      }).catch((e) => log(`low-balance mail failed: ${e.message}`));
    }
    return true;
  }

  // --- handover alerts: whoever starts a register's handover (through this relayer or not), its alert
  // addresses (config.handoverAlerts, written by ChainIntegrate at the register's creation) and ChainIntegrate
  // get an e-mail, so that an unwanted one is cancelled within the 3 days (as GasTrace, review N-03).
  const OWNERSHIP_STARTED = iface.getEvent("OwnershipTransferStarted").topicHash;
  let watchedTo = null;
  async function watchHandovers() {
    const latest = await provider.getBlockNumber();
    if (watchedTo === null) watchedTo = config.watchFromBlock !== undefined ? Number(config.watchFromBlock) - 1 : latest - 1;
    for (let from = watchedTo + 1; from <= latest; from += 5000) {
      const to = Math.min(from + 4999, latest);
      const logs = await provider.getLogs({ fromBlock: from, toBlock: to, topics: [OWNERSHIP_STARTED] });
      for (const l of logs) {
        let registry;
        try { registry = await checkRegistry(l.address); } catch { continue; }
        const ev = iface.parseLog(l);
        await handoverAlert(registry, ev.args.previousOwner, ev.args.newOwner, Number(ev.args.readyAt), l.transactionHash);
      }
      watchedTo = to;
    }
  }
  async function handoverAlert(registry, previousOwner, newOwner, readyAt, txHash) {
    const all = config.handoverAlerts || {};
    const alerts = (all[registry] || all[registry.toLowerCase()] || []).filter((m) => /^[^\s@]+@[^\s@]+$/.test(m));
    const when = new Date(readyAt * 1000).toLocaleString("it-IT", { timeZone: config.mailTimeZone || "Europe/Rome", dateStyle: "long", timeStyle: "short" });
    const text =
      `È iniziata la cessione del vostro registro CarTrace ${registry} a un altro account (${newOwner}).\n` +
      `Si potrà completare dal ${when}.\n\n` +
      `Se l'avete chiesta voi, non dovete fare nulla.\n` +
      `Se NON l'avete chiesta: aprite cartrace.chainintegrate.it dal computer amministratore, Impostazioni, ` +
      `"Annulla la cessione", e scrivete subito a info@chainintegrate.it.\n\n` +
      `The handover of your CarTrace register ${registry} to another account (${newOwner}) has started; it can ` +
      `complete from ${new Date(readyAt * 1000).toISOString()}. If you did not ask for it, cancel it from the page ` +
      `(Settings, "Cancel the handover") and write to info@chainintegrate.it.\n`;
    log(`handover of ${registry} started (${txHash}) to ${newOwner}, ready at ${readyAt}: ${alerts.length} alert address(es)`);
    if (!sendMail) return;
    const subject = "CarTrace: cessione del registro avviata / register handover started";
    for (const to of alerts.length ? [alerts.join(", "), null] : [null]) {
      await sendMail({ ...(to ? { to } : {}), subject, text: to ? text : `${text}\n(previous owner ${previousOwner}, transaction ${txHash})` })
        .catch((e) => log(`handover alert mail failed: ${e.message}`));
    }
  }

  // --- endpoints ---
  async function info() {
    return {
      relayer: wallet.address,
      chainId: Number(config.chainId),
      factory: getAddress(config.factory),
      balance: formatEther(await provider.getBalance(wallet.address)),
      mail: Boolean(sendMail),
      methods: Object.keys(METHODS),
    };
  }

  /** POST /relay/op { registry, method, args }: args exactly as the register's function takes them. */
  async function postOp(body, ip) {
    ipLimit(ip);
    const registry = await checkRegistry(body.registry);
    const rule = METHODS[body.method];
    if (!rule || !Object.prototype.hasOwnProperty.call(METHODS, body.method)) throw new Refused(`method: one of ${Object.keys(METHODS).join(", ")}`);
    const fn = iface.getFunction(body.method);
    if (!Array.isArray(body.args) || body.args.length !== fn.inputs.length) throw new Refused(`args: ${fn.inputs.length} arguments for ${body.method}`);
    if (JSON.stringify(body.args).length > limits.maxBodyBytes) throw new Refused("args: too large");
    const args = body.args;
    hexBytes("signature", args[args.length - 1], 2048);

    const reg = new Contract(registry, REGISTRY_ABI, provider);
    if (rule.active && !(await factory.isActive(registry))) throw new Refused("the register's authorization has ended", 403);
    if (rule.issuer && !ISSUER_ROLES.includes(Number(await factory.roleOf(registry)))) throw new Refused("this register's role cannot issue certified cars", 403);
    if (rule.project && checkAccount) {
      const owner = await reg.owner();
      let r;
      try { r = await checkAccount(owner); } catch (e) { log(`account check: ${hide(e.message)}`); throw new Refused("the account service does not answer, try again shortly", 503); }
      if (!r.cartrace) throw new Refused("this register's account does not have CarTrace", 403);
    }
    if (rule.signer !== undefined) {
      const signer = args[rule.signer];
      if (!isAddress(signer) || !(await reg.isAuthorized(signer))) throw new Refused("signer: not the owner nor an authorized phone", 403);
    }
    if (rule.by !== undefined && (!isAddress(args[rule.by]) || !(await reg.isAuthorized(args[rule.by])))) throw new Refused("cancel: not the owner nor an authorized phone", 403);
    if (body.method === "recordService") hexBytes("payload.contentRef", args[0] && args[0].contentRef, limits.maxRefBytes);
    if (body.method === "issueVehicle") hexBytes("recordRef", args[2], limits.maxRefBytes);
    if (body.method === "shareRecordKey") hexBytes("wrap", args[1], limits.maxWrapBytes);
    if (body.method === "cancelNoncesSigned" && (!Array.isArray(args[1]) || args[1].length > limits.maxNonces)) throw new Refused(`nonces: at most ${limits.maxNonces}`);
    try {
      fn.inputs.forEach((p, i) => AbiCoder.defaultAbiCoder().encode([p], [args[i]])); // malformed arguments: refused here
    } catch {
      throw new Refused("args: malformed");
    }
    return relay(registry, body.method, args);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > limits.maxBodyBytes) { reject(new Refused("request too large", 413)); req.destroy(); } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, obj) => {
      const headers = { "content-type": "application/json", "cache-control": "no-store" };
      if (origin && allowedOrigins.includes(origin)) { headers["access-control-allow-origin"] = origin; headers.vary = "Origin"; }
      res.writeHead(status, headers);
      res.end(JSON.stringify(obj));
    };
    try {
      // The site itself (same origin) and the staff app (config.allowedOrigins); any other site is refused.
      const same = origin === `https://${req.headers.host}`;
      if (origin && !same && !allowedOrigins.includes(origin)) throw new Refused("origin not allowed", 403);
      const url = new URL(req.url, "http://localhost");
      const ip = String(req.headers["x-real-ip"] || req.socket.remoteAddress);
      if (req.method === "OPTIONS") {
        if (!origin || !allowedOrigins.includes(origin)) return send(403, { error: "origin not allowed" });
        res.writeHead(204, { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600", vary: "Origin" });
        return res.end();
      }
      if (req.method === "GET" && url.pathname === "/relay/info") return send(200, await info());
      if (req.method === "GET" && url.pathname === "/relay/status") {
        const h = String(url.searchParams.get("hash") || "");
        const t = txs.get(h) || txs.get(h.toLowerCase());
        return t ? send(200, { state: t.state, ...(t.blockNumber ? { blockNumber: t.blockNumber } : {}) }) : send(404, { error: "unknown transaction" });
      }
      if (req.method === "POST" && url.pathname === "/relay/op") {
        let body;
        try { body = JSON.parse(await readBody(req)); } catch (e) { if (e instanceof Refused) throw e; throw new Refused("body is not JSON"); }
        return send(200, await postOp(body || {}, ip));
      }
      send(404, { error: "not found" });
    } catch (e) {
      if (e instanceof Refused) {
        log(`refused (${e.status}): ${e.message}`);
        return send(e.status, { error: hide(e.message), ...(e.extra ? { detail: e.extra } : {}) });
      }
      log(`error: ${e.stack || e.message}`);
      send(500, { error: "internal error" });
    }
  });

  const toResume = loadJournal();
  if (toResume.length) log(`journal: taking up ${toResume.length} operation(s) left pending`);
  const resumed = Promise.all(toResume.map((h) => follow(h).catch((e) => log(`resume ${h}: ${e.message}`))));

  /** The handover watch as the service runs it every minute: an error is logged (without the node's key), never thrown. */
  const watch = () => watchHandovers().catch((e) => log(`handover watch: ${e.shortMessage || e.message}`));

  return { server, info, checkBalance, resumed, watchHandovers, watch };
}

// ------------------------------------------------------------------------------------------------
// Command line
// ------------------------------------------------------------------------------------------------

let startHide = (s) => s; // the start's errors, once the configuration is read

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "new-key") {
    const file = rest[0];
    if (!file) throw new Error("usage: node relay.js new-key <file>");
    if (fs.existsSync(file)) throw new Error(`${file} already exists`);
    const w = Wallet.createRandom();
    fs.writeFileSync(file, w.privateKey + "\n", { mode: 0o600 });
    console.log(`Relayer address: ${w.address}\nFund it with LYX on LUKSO.`);
    return;
  }
  if (cmd === "serve") {
    const i = rest.indexOf("--config");
    const config = loadConfig(i >= 0 ? rest[i + 1] : "/etc/cartrace-relay/config.json");
    startHide = redactor(config.rpc);
    const provider = new JsonRpcProvider(config.rpc, Number(config.chainId), { staticNetwork: true });
    const chainId = Number(await provider.send("eth_chainId", []));
    if (chainId !== Number(config.chainId)) throw new Error(`the RPC is on chain ${chainId}, not ${config.chainId}`);
    const f = new Contract(config.factory, FACTORY_ABI, provider);
    let impl;
    try { impl = await f.implementation(); } catch { throw new Error(`no CarTrace factory at ${config.factory}`); }
    if ((await provider.getCode(impl)) === "0x") throw new Error(`the factory's implementation ${impl} has no code`);
    const wallet = loadKey(config.keyFile).connect(provider);
    const mail = require("./mail");
    let checkAccount = null;
    if (config.accountCheck) {
      const key = loadKey.secret(config.accountCheck.keyFile);
      checkAccount = createAccountCheck({ url: config.accountCheck.url || "https://account.chainintegrate.it/api/account/check", key });
    }
    const relayer = createRelayer({ provider, wallet, config, sendMail: mail.smtpReady() ? mail.sendMail : null, checkAccount });
    await new Promise((r) => relayer.server.listen(config.listen.port, config.listen.host, r));
    const i0 = await relayer.info();
    log(`relayer ${i0.relayer} on chain ${i0.chainId}, balance ${i0.balance} LYX, factory ${i0.factory}, mail ${i0.mail ? "on" : "OFF (no SMTP settings)"}, account check ${checkAccount ? "on" : "OFF (no accountCheck)"}`);
    log(`listening on http://${config.listen.host}:${config.listen.port}`);
    relayer.checkBalance().catch(() => {});
    relayer.watch();
    setInterval(relayer.watch, Number(config.watchEveryMs || 60000));
    return;
  }
  console.log("usage: node relay.js new-key <file> | serve --config <file>");
}

if (require.main === module) {
  main().catch((e) => {
    console.error("Error: " + startHide(String(e.shortMessage || e.message)));
    process.exit(1);
  });
}

module.exports = { createRelayer, loadConfig, Refused, DEFAULT_LIMITS, METHODS };
