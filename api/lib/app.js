"use strict";
// CarTrace's /api/ (docs/DESIGN.md §7, §11.3). Plain node:http behind nginx, which sets X-Real-IP.
//
//   GET  /api/health
//   POST /api/session/challenge  { address }                    -> { message, ticket }
//   POST /api/session            { message, ticket, signature } -> { account, administrator } + the session cookie
//   POST /api/session/end                                       -> clears the cookie
//   GET  /api/me                                                -> the account, its cars and limit, its registers
//   POST /api/vehicle-id         { vin }                        -> { vehicleId, checkDigit }
//   POST /api/files              { purpose, data }              -> { cid, uri, keccak256, size }
//   GET  /api/keys                                              -> { record, versions } of the account's logbook key, or 404
//   POST /api/keys               { record }                     -> stores a version (first, or a new password); the
//        public key never changes. GET /api/keys/history -> every version. POST /api/keys/public { account } -> the
//        public key of an account (for a workshop or a seller handing it a key); all with a session
//   POST /api/rpc                { jsonrpc, id, method, params } -> the node's answer: reading only, one call per
//        request, logs of one address over at most 100,000 blocks; the site's pages read ChainIntegrate's node
//        through it, so the node's key never reaches a browser
//        (or, for a business's staff phone, without a session: { purpose, data, operator: { register, key, nonce,
//        validUntil, signature } }, a personal_sign of uploadMessage(...) by an operator key of an active register)
//
// Every POST must carry "content-type: application/json" and "x-cartrace: 1", and an Origin, when present, equal
// to the site's (the cookie is SameSite=Strict as well). Answers are JSON { error, problem? } on failure. Nothing
// about a VIN or a file's content is ever logged.
const crypto = require("crypto");
const http = require("http");
const { ethers } = require("ethers");
const S = require("./session");
const { normalizeVin, checkDigit, vehicleId } = require("./vin");
const { checkPayload } = require("./payload");
const { perMinute, Daily } = require("./limits");
const { redactor } = require("./redact");
const { checkRecord, createKeyStore } = require("./keys");
const { createPeople, TOKEN } = require("./people");

const MAX_BODY = 7 * 1024 * 1024 + 1024;
const RPC_READ = new Set(["eth_chainId", "eth_blockNumber", "eth_call", "eth_estimateGas", "eth_gasPrice", "eth_feeHistory", "eth_maxPriorityFeePerGas",
  "eth_getBalance", "eth_getCode", "eth_getStorageAt", "eth_getTransactionCount", "eth_getTransactionByHash", "eth_getTransactionReceipt",
  "eth_getBlockByNumber", "eth_getBlockByHash", "eth_getLogs"]);
const MAX_LOG_BLOCKS = 100000n;
function logsFilterOk(f) {
  if (!f || typeof f !== "object" || !f.address) return false;
  if (f.blockHash) return f.fromBlock === undefined && f.toBlock === undefined;
  try { const a = BigInt(f.fromBlock), b = BigInt(f.toBlock); return a <= b && b - a <= MAX_LOG_BLOCKS; } catch { return false; }
} // a 5 MB file in base64 and the fields around it

class HttpError extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}

/** The message a staff phone signs for one upload. */
function uploadMessage({ domain, register, contentHash, nonce, validUntil }) {
  return ["CarTrace upload", `Site: ${domain}`, `Register: ${ethers.getAddress(register)}`, `Content: ${contentHash}`, `Nonce: ${nonce}`, `Valid until: ${validUntil}`].join("\n");
}

function createApp({ config, chain, isAccount, ipfsAdd, ledger, log: rawLog = console, fetchImpl = fetch, profiles = null }) {
  const L = config.limits;
  // Nothing logged may carry the node's URL and key (ethers writes the request URL into its errors).
  const hide = redactor(config.rpc);
  const log = { error: (...a) => rawLog.error(...a.map(hide)) };
  const minute = perMinute();
  const daily = new Daily(config.dataDir);
  const usedNonces = S.nonceStore();
  const usedUploadNonces = S.nonceStore();
  const keys = createKeyStore(config.dataDir);
  const people = createPeople(config.dataDir);

  const sessionOf = (req) => {
    const s = S.readCookie(config.sessionKey, req.headers.cookie);
    if (!s) throw new HttpError(401, "no_session");
    return s;
  };

  /**
   * The account may use CarTrace: a ChainIntegrate Account with CarTrace among its projects (the account service,
   * cached). Asked at sign-in and again before each write, so a project taken away stops the writes within the hour.
   * `lenient`: the service unreachable lets the request through (reads only).
   */
  async function allowed(account, { lenient = false } = {}) {
    let r;
    try { r = await isAccount(account); } catch (e) {
      log.error("account check:", e.message);
      if (lenient) return;
      throw new HttpError(503, "account_service_unavailable");
    }
    if (typeof r === "boolean") r = { account: r, cartrace: r };
    if (!r || !r.account) throw new HttpError(403, "not_an_account");
    if (!r.cartrace) throw new HttpError(403, "cartrace_not_enabled");
  }

  /** "business" when the session's key is an administrator and the account has an active register. */
  async function tierOf(s) {
    if (!s.admin) return { tier: "owner", registers: null };
    const registers = await chain.registersOf(s.account);
    return { tier: registers.some((r) => r.active) ? "business" : "owner", registers };
  }

  const routes = {
    "GET /api/health": async () => ({ ok: true, chainId: config.chainId }),

    "POST /api/session/challenge": async ({ body }) => {
      if (!body || typeof body.address !== "string" || !ethers.isAddress(body.address)) throw new HttpError(400, "bad_request", { problem: "address" });
      return S.challenge({ key: config.sessionKey, domain: config.domain, origin: config.origin, chainId: config.chainId, address: body.address });
    },

    "POST /api/session": async ({ body, setCookie }) => {
      let v;
      try {
        v = await S.verify({ key: config.sessionKey, domain: config.domain, origin: config.origin, chainId: config.chainId, message: body && body.message, ticket: body && body.ticket, signature: body && body.signature, isValidSignature: chain.isValidSignature, usedNonces });
      } catch (e) {
        if (e.code) throw new HttpError(e.code === "bad_signature" ? 401 : 400, e.code);
        throw e;
      }
      await allowed(v.account);
      const admin = await chain.isAdministrator(v.account, v.key);
      setCookie(S.setCookie(config.sessionKey, { account: v.account, key: v.key, admin, exp: v.expires }));
      return { account: v.account, administrator: admin, expires: new Date(v.expires).toISOString() };
    },

    "POST /api/session/end": async ({ setCookie }) => { setCookie(S.clearCookie()); return { ok: true }; },

    "GET /api/me": async ({ req }) => {
      const s = sessionOf(req);
      await allowed(s.account, { lenient: true });
      const [cars, t] = await Promise.all([chain.carsOf(s.account), tierOf(s)]);
      const registers = t.registers || (await chain.registersOf(s.account));
      return { account: s.account, administrator: s.admin, cars, carLimit: t.tier === "business" ? null : L.carLimit, registers };
    },

    "POST /api/vehicle-id": async ({ req, body }) => {
      const s = sessionOf(req);
      await allowed(s.account);
      const vin = normalizeVin(body && body.vin);
      if (!vin) throw new HttpError(400, "bad_request", { problem: "vin" });
      const t = await tierOf(s);
      if (t.tier === "owner") {
        const cars = await chain.carsOf(s.account);
        if (cars >= L.carLimit) throw new HttpError(403, "car_limit", { cars, carLimit: L.carLimit });
      }
      if (!daily.take(s.account, "vehicle-id", L.vehicleIdPerDay[t.tier])) throw new HttpError(429, "daily_limit");
      return { vehicleId: vehicleId(config.vinKey, vin), checkDigit: checkDigit(vin) };
    },

    "POST /api/files": async ({ req, body }) => {
      if (!body || typeof body.purpose !== "string" || typeof body.data !== "string") throw new HttpError(400, "bad_request", { problem: "fields" });
      const bytes = Buffer.from(body.data, "base64");
      if (bytes.toString("base64") !== body.data.replace(/\s/g, "")) throw new HttpError(400, "bad_request", { problem: "base64" });
      const checked = checkPayload(body.purpose, bytes);
      if (!checked.ok) throw new HttpError(400, "bad_payload", { problem: checked.problem });
      const contentHash = ethers.keccak256(bytes);

      let who, tier;
      if (body.operator) {
        const o = body.operator;
        if (!o || !ethers.isAddress(o.register) || !ethers.isAddress(o.key) || !/^[0-9a-f]{16,64}$/.test(String(o.nonce)) || typeof o.validUntil !== "string") throw new HttpError(400, "bad_request", { problem: "operator" });
        const until = Date.parse(o.validUntil);
        if (!(until > Date.now()) || until - Date.now() > 3600000) throw new HttpError(400, "bad_request", { problem: "validUntil" });
        if (usedUploadNonces.has(o.nonce)) throw new HttpError(409, "used");
        const msg = uploadMessage({ domain: config.domain, register: o.register, contentHash, nonce: o.nonce, validUntil: o.validUntil });
        let signer;
        try { signer = ethers.verifyMessage(msg, o.signature); } catch { throw new HttpError(401, "bad_signature"); }
        if (signer !== ethers.getAddress(o.key)) throw new HttpError(401, "bad_signature");
        const op = await chain.operatorOf(o.register, signer);
        if (!op.ok) throw new HttpError(403, op.problem);
        usedUploadNonces.set(o.nonce, until);
        who = ethers.getAddress(o.register); tier = "operator";
      } else {
        const s = sessionOf(req);
        await allowed(s.account);
        who = s.account; tier = (await tierOf(s)).tier;
      }
      if (!minute(`upload:${who}`, 30)) throw new HttpError(429, "rate_limited");
      if (!daily.take(who, "uploads", L.uploadsPerDay[tier])) throw new HttpError(429, "daily_limit");
      if (!daily.take(who, "bytes", L.uploadBytesPerDay[tier], bytes.length)) throw new HttpError(429, "daily_limit", { problem: "bytes" });
      let cid;
      try { cid = await ipfsAdd(bytes, body.purpose === "data" ? "cartrace.json" : "cartrace.bin"); } catch (e) { log.error("ipfs:", e.message); throw new HttpError(502, "storage_unavailable"); }
      ledger.append({ cid, purpose: body.purpose, by: who, tier, bytes: bytes.length });
      return { cid, uri: `ipfs://${cid}`, keccak256: contentHash, size: bytes.length };
    },
  };

  // The owners' logbook keys (docs/DESIGN.md §5.6): stored, never opened.
  routes["GET /api/keys"] = async ({ req }) => {
    const s = sessionOf(req);
    const k = keys.get(s.account);
    if (!k) throw new HttpError(404, "no_key");
    return { record: k.current, versions: k.versions };
  };
  routes["GET /api/keys/history"] = async ({ req }) => ({ records: keys.history(sessionOf(req).account) });
  routes["POST /api/keys"] = async ({ req, body }) => {
    const s = sessionOf(req);
    await allowed(s.account);
    const problem = checkRecord(body && body.record);
    if (problem) throw new HttpError(400, "bad_request", { problem });
    if (!daily.take(s.account, "keys", 20)) throw new HttpError(429, "daily_limit");
    try { return { stored: keys.put(s.account, body.record) }; } catch (e) {
      if (e.code) throw new HttpError(409, e.code);
      throw e;
    }
  };
  routes["POST /api/keys/public"] = async ({ req, body }) => {
    sessionOf(req);
    if (!body || typeof body.account !== "string" || !ethers.isAddress(body.account)) throw new HttpError(400, "bad_request", { problem: "account" });
    const k = keys.get(body.account);
    if (!k) throw new HttpError(404, "no_key");
    return { account: ethers.getAddress(body.account), publicKey: k.current.publicKey };
  };

  // Finding who receives a car by name (LUKSO's profile index, through this server): each result says whether it can
  // receive a car, that is, whether it has a CarTrace logbook key.
  routes["POST /api/profiles/search"] = async ({ req, body }) => {
    const s = sessionOf(req);
    const q = body && typeof body.q === "string" ? body.q.trim() : "";
    if (q.length < 2 || q.length > 80) throw new HttpError(400, "bad_request", { problem: "q" });
    if (!profiles) throw new HttpError(503, "profiles_unavailable");
    if (!minute(`profiles:${s.account}`, 30)) throw new HttpError(429, "rate_limited");
    let found;
    try { found = await profiles.search(q); } catch (e) { log.error("profiles:", e.message); throw new HttpError(503, "profiles_unavailable"); }
    return { profiles: found.slice(0, 10).map((p) => ({ ...p, you: p.address === s.account, canReceive: p.address !== s.account && Boolean(keys.get(p.address)) })) };
  };
  routes["GET /api/profiles/me"] = async ({ req }) => {
    const s = sessionOf(req);
    let p = null;
    if (profiles) { try { p = await profiles.byAddress(s.account); } catch (e) { log.error("profiles:", e.message); } }
    const { tagOf } = require("./profiles");
    return p || { address: s.account, name: "", tag: tagOf(s.account, ""), picture: null };
  };

  // People who use a car without owning it (lib/people.js, docs/DESIGN.md §5.7). Who holds the car is read from the
  // registry at every request.
  const PEOPLE_ERRORS = { bad_request: 400, bad_payload: 400, not_the_owner: 403, not_allowed_here: 403, not_found: 404, too_many_people: 409, too_many_waiting: 409 };
  const attempt = (fn) => { try { return fn(); } catch (e) { if (e.people) throw new HttpError(PEOPLE_ERRORS[e.people] || 400, e.people); throw e; } };
  async function profileOf(account) {
    const { tagOf } = require("./profiles");
    let p = null;
    if (profiles) { try { p = await profiles.byAddress(account); } catch (e) { log.error("profiles:", e.message); } }
    return p || { address: account, name: "", tag: tagOf(account, ""), picture: null };
  }
  const publicKeyOf = (account) => { const k = keys.get(account); return k ? k.current.publicKey : null; };
  const holderOf = async (tokenId) => { try { return await chain.holderOf(tokenId); } catch (e) { log.error("holder:", e.message); throw new HttpError(502, "upstream"); } };
  /** A route on one car: `fn({ s, body, tokenId, holder })` for a signed-in account, allowed again when it writes. */
  const onCar = (write, fn) => async ({ req, body }) => {
    const s = sessionOf(req);
    await allowed(s.account, { lenient: !write });
    const tokenId = body && typeof body.tokenId === "string" ? body.tokenId.toLowerCase() : "";
    if (!TOKEN.test(tokenId)) throw new HttpError(400, "bad_request", { problem: "tokenId" });
    const holder = await holderOf(tokenId);
    if (!holder) throw new HttpError(404, "not_found");
    return fn({ s, body, tokenId, holder });
  };
  const accountIn = (body) => { if (typeof body.account !== "string" || !ethers.isAddress(body.account)) throw new HttpError(400, "bad_request", { problem: "account" }); return ethers.getAddress(body.account); };

  routes["POST /api/people/list"] = onCar(false, async ({ s, tokenId, holder }) => {
    const l = attempt(() => people.list(tokenId, holder, s.account));
    const authors = [...new Set([...l.people.map((p) => p.account), ...l.entries.map((e) => e.author)])];
    const profile = Object.fromEntries(await Promise.all(authors.map(async (a) => [a, await profileOf(a)])));
    return {
      people: l.people.map((p) => ({ ...p, publicKey: publicKeyOf(p.account), profile: profile[p.account] })),
      entries: l.entries.map((e) => ({ ...e, profile: profile[e.author] })),
    };
  });
  routes["POST /api/people/set"] = onCar(true, async ({ s, body, tokenId, holder }) => {
    const who = accountIn(body);
    if (!publicKeyOf(who)) throw new HttpError(404, "no_key");
    const now = holder === s.account ? people.mine(tokenId, holder, who) : null;
    if ((!now || now.scope !== body.scope) && !daily.take(s.account, "invites", L.invitesPerDay || 20)) throw new HttpError(429, "daily_limit");
    return { result: attempt(() => people.set(tokenId, holder, s.account, { person: who, scope: body.scope, card: body.card })) };
  });
  // Taking someone out, or leaving, is never held up by the account service.
  routes["POST /api/people/remove"] = onCar(false, async ({ s, body, tokenId, holder }) => { attempt(() => people.remove(tokenId, holder, s.account, accountIn(body))); return { ok: true }; });
  routes["POST /api/people/accept"] = onCar(true, async ({ s, tokenId, holder }) => { attempt(() => people.accept(tokenId, holder, s.account)); return { ok: true }; });
  routes["GET /api/people/mine"] = async ({ req }) => {
    const s = sessionOf(req);
    const uses = [], toConfirm = {}, accepted = {}; // the last two: this account's own cars
    for (const tokenId of people.involving(s.account)) {
      const holder = await holderOf(tokenId);
      if (!holder) continue;
      if (holder === s.account) { const n = people.waiting(tokenId, holder); if (n) toConfirm[tokenId] = n; accepted[tokenId] = people.accepted(tokenId, holder); continue; }
      const m = people.mine(tokenId, holder, s.account);
      if (m) uses.push({ ...m, ownerKey: publicKeyOf(holder), ownerProfile: await profileOf(holder) });
    }
    return { uses, toConfirm, accepted };
  };
  const countUpload = async (s, size) => {
    const { tier } = await tierOf(s);
    if (!minute(`upload:${s.account}`, 30)) throw new HttpError(429, "rate_limited");
    if (!daily.take(s.account, "uploads", L.uploadsPerDay[tier])) throw new HttpError(429, "daily_limit");
    if (!daily.take(s.account, "bytes", L.uploadBytesPerDay[tier], size)) throw new HttpError(429, "daily_limit", { problem: "bytes" });
  };
  routes["POST /api/pending/photo"] = onCar(true, async ({ s, body, tokenId, holder }) => {
    const bytes = attempt(() => people.checkPhoto(tokenId, holder, s.account, body.data));
    await countUpload(s, bytes.length);
    return { id: attempt(() => people.addPhoto(tokenId, holder, s.account, bytes)) };
  });
  routes["POST /api/pending/photo/read"] = onCar(false, async ({ s, body, tokenId, holder }) => ({ data: attempt(() => people.photo(tokenId, holder, s.account, body.id)).toString("base64") }));
  routes["POST /api/pending/add"] = onCar(true, async ({ s, body, tokenId, holder }) => {
    const entry = { file: body.file, photos: body.photos === undefined ? [] : body.photos };
    attempt(() => people.checkEntry(tokenId, holder, s.account, entry));
    await countUpload(s, entry.file.length);
    attempt(() => people.checkEntry(tokenId, holder, s.account, entry)); // again: another request may have come between
    return { id: attempt(() => people.addEntry(tokenId, holder, s.account, entry)) };
  });
  routes["POST /api/pending/withdraw"] = onCar(false, async ({ s, body, tokenId, holder }) => { attempt(() => people.withdraw(tokenId, holder, s.account, body.id)); return { ok: true }; });
  routes["POST /api/pending/done"] = onCar(false, async ({ s, body, tokenId, holder }) => { attempt(() => people.done(tokenId, holder, s.account, body.id, body.result)); return { ok: true }; });

  routes["POST /api/rpc"] = async ({ body, ip }) => {
    if (!minute(`rpc:${ip}`, L.rpcPerIpPerMinute || 120)) throw new HttpError(429, "rate_limited");
    if (!body || Array.isArray(body) || !RPC_READ.has(body.method) || !Array.isArray(body.params || []) || JSON.stringify(body).length > 16384) {
      throw new HttpError(400, "not_allowed", { problem: "rpc_method" });
    }
    const params = body.params || [];
    if (body.method === "eth_getLogs" && !logsFilterOk(params[0])) throw new HttpError(400, "not_allowed", { problem: "rpc_logs_range" });
    const id = typeof body.id === "number" || typeof body.id === "string" ? body.id : 1;
    let b;
    try {
      const r = await fetchImpl(config.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: body.method, params }), signal: AbortSignal.timeout(15000) });
      b = await r.json();
    } catch { throw new HttpError(502, "upstream"); }
    if (b && b.error) return { jsonrpc: "2.0", id, error: { code: Number.isInteger(b.error.code) ? b.error.code : -32603, message: String(b.error.message || "error").slice(0, 300), ...(b.error.data !== undefined ? { data: b.error.data } : {}) } };
    if (!b || !("result" in b)) throw new HttpError(502, "upstream");
    return { jsonrpc: "2.0", id, result: b.result };
  };

  function handler(req, res) {
    const cookies = [];
    const send = (status, obj) => {
      const headers = { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" };
      if (cookies.length) headers["set-cookie"] = cookies;
      res.writeHead(status, headers);
      res.end(JSON.stringify(obj));
    };
    const url = new URL(req.url, "http://x");
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return send(404, { error: "not_found" });
    const ip = String(req.headers["x-real-ip"] || req.socket.remoteAddress);
    // The network's readings have their own limit, in their route: a page makes many, and they must not use up this one.
    if (url.pathname !== "/api/rpc" && !minute(`ip:${ip}`, L.perIpPerMinute) && url.pathname !== "/api/health") return send(429, { error: "rate_limited" });

    const run = async (body) => {
      try {
        send(200, await route({ req, body, ip, setCookie: (c) => cookies.push(c) }));
      } catch (e) {
        if (e instanceof HttpError) return send(e.status, { error: e.code, ...e.extra });
        log.error(`${url.pathname}:`, e.message);
        send(500, { error: "internal" });
      }
    };
    if (req.method === "GET") return run(null);

    if (!String(req.headers["content-type"] || "").startsWith("application/json") || req.headers["x-cartrace"] !== "1") return send(400, { error: "bad_request", problem: "headers" });
    if (req.headers.origin && req.headers.origin !== config.origin) return send(403, { error: "origin" });
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { send(413, { error: "too_large" }); req.destroy(); } else chunks.push(c);
    });
    req.on("end", () => {
      if (res.writableEnded) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return send(400, { error: "bad_request", problem: "json" }); }
      run(body);
    });
  }

  return { handler, server: () => http.createServer(handler) };
}

module.exports = { createApp, uploadMessage, HttpError };
