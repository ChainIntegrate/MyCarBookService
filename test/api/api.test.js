// CarTrace's /api/ (api/) against the real contracts on a local chain: sign-in, sessions, the VIN's code, uploads,
// limits, businesses and their staff phones. The account service and the IPFS node are stand-ins.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { createApp, uploadMessage } = require("../../api/lib/app");
const { createChain } = require("../../api/lib/chain");
const { normalizeVin, checkDigit } = require("../../api/lib/vin");
const { checkPayload } = require("../../api/lib/payload");
const S = require("../../api/lib/session");

const ADMIN_PERMS = 0x7f3f06n;
const ACCESS_PERMS = 0x800n | 0x40000n | 0x200000n | 0x400000n;
const ORIGIN = "https://cartrace.chainintegrate.it";
const VIN = "1M8GDM9AXKP042788"; // a VIN with a valid check digit
const b64url = (n) => Buffer.from(ethers.randomBytes(n)).toString("base64url");
const envelope = (over = {}) => Buffer.from(JSON.stringify({ v: 1, alg: "A256GCM", iv: b64url(12), ct: b64url(64), ...over }));

describe("CarTrace /api/", function () {
  this.timeout(60000);
  let ctx;

  before(async () => {
    const [deployer, relayer] = await ethers.getSigners();
    const ownerKey = ethers.Wallet.createRandom().connect(ethers.provider);
    const accessKey = ethers.Wallet.createRandom().connect(ethers.provider);
    const bizKey = ethers.Wallet.createRandom();
    const bizAccess = ethers.Wallet.createRandom();
    const staff = ethers.Wallet.createRandom();
    const strangerKey = ethers.Wallet.createRandom();
    await relayer.sendTransaction({ to: ownerKey.address, value: ethers.parseEther("1") });

    const MUP = await ethers.getContractFactory("MockUniversalProfile");
    const ownerUp = await MUP.deploy([ownerKey.address, accessKey.address], [ADMIN_PERMS, ACCESS_PERMS]);
    const bizUp = await MUP.deploy([bizKey.address, bizAccess.address], [ADMIN_PERMS, ACCESS_PERMS]);
    const strangerUp = await MUP.deploy([strangerKey.address], [ADMIN_PERMS]);

    const factory = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy(deployer.address);
    const vehicles = await (await ethers.getContractFactory("VehicleRegistry")).deploy("MyCarBook Vehicles", "MCBV", deployer.address, await factory.getAddress());
    await factory.setVehicleRegistry(await vehicles.getAddress());
    const until = BigInt(await time.latest()) + 365n * 86400n;
    const regAddr = await factory.predictRegistryAddress(ethers.id("biz"));
    await factory.createRegistry(ethers.id("biz"), await bizUp.getAddress(), 1, "Officina Rossi", "ROSSI", until);
    const register = await ethers.getContractAt("ServiceRegistry", regAddr);
    const now = BigInt(await time.latest());
    const v = { nonce: 1n, validFrom: now - 60n, deadline: now + 3600n };
    const { chainId } = await ethers.provider.getNetwork();
    const sig = await bizKey.signTypedData({ name: "MyCarBookServiceRegistry", version: "1", chainId, verifyingContract: regAddr },
      { SetOperator: [{ name: "operator", type: "address" }, { name: "enabled", type: "bool" }, { name: "nonce", type: "uint256" }, { name: "validFrom", type: "uint256" }, { name: "deadline", type: "uint256" }] },
      { operator: staff.address, enabled: true, ...v });
    await register.connect(relayer).setOperatorSigned(staff.address, true, v, sig);

    // One car already in the private owner's account (the limit is set to 1 below).
    const mint = vehicles.interface.encodeFunctionData("mint", [ethers.id("car-1"), ethers.id("content"), ethers.toUtf8Bytes("ipfs://QmCar")]);
    await ownerUp.connect(ownerKey).execute(await vehicles.getAddress(), mint);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-api-"));
    const pinned = [];
    const upstream = [];
    const accounts = new Set([await ownerUp.getAddress(), await bizUp.getAddress()]);
    let accountServiceUp = true;
    const withoutCartrace = new Set(); // accounts whose projects leave CarTrace out
    const config = {
      chainId: Number(chainId), origin: ORIGIN, rpc: "https://rpc.chainintegrate.it/rpc/SECRET", domain: "cartrace.chainintegrate.it",
      vinKey: Buffer.alloc(32, 7), sessionKey: "s".repeat(40), dataDir: dir,
      limits: { perIpPerMinute: 1000, carLimit: 1, vehicleIdPerDay: { owner: 3, business: 50 }, uploadsPerDay: { owner: 4, business: 50, operator: 50 }, uploadBytesPerDay: { owner: 5e6, business: 1e8, operator: 1e8 } },
    };
    const app = createApp({
      config,
      chain: createChain({ provider: ethers.provider, factory: await factory.getAddress(), vehicleRegistry: await vehicles.getAddress() }),
      isAccount: async (a) => {
        if (!accountServiceUp) throw new Error("down");
        const yes = accounts.has(ethers.getAddress(a));
        return { account: yes, cartrace: yes && !withoutCartrace.has(ethers.getAddress(a)) };
      },
      ipfsAdd: async (bytes) => { pinned.push(bytes); return "Qm" + String(pinned.length).padStart(44, "0"); },
      ledger: { append: (e) => fs.appendFileSync(path.join(dir, "pins.jsonl"), JSON.stringify(e) + "\n") },
      log: { error() {} },
      // The node behind /api/rpc: answers with what it was asked, and records the URL used.
      fetchImpl: async (url, init) => { upstream.push({ url, body: JSON.parse(init.body) }); const b = JSON.parse(init.body); return { json: async () => (b.method === "eth_call" ? { jsonrpc: "2.0", id: 1, error: { code: 3, message: "execution reverted", data: "0x1234" } } : { jsonrpc: "2.0", id: 1, result: "0x2a" }) }; },
    });
    const server = app.server().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function call(method, route, body, { cookie, headers = {} } = {}) {
      const h = method === "POST" ? { "content-type": "application/json", "x-cartrace": "1", ...headers } : { ...headers };
      if (cookie) h.cookie = cookie;
      const res = await fetch(base + route, { method, headers: h, body: method === "POST" ? JSON.stringify(body || {}) : undefined });
      const setCookie = res.headers.get("set-cookie");
      return { status: res.status, body: await res.json(), cookie: setCookie ? setCookie.split(";")[0] : null, setCookie };
    }
    async function signIn(up, key) {
      const ch = await call("POST", "/api/session/challenge", { address: await up.getAddress() });
      return call("POST", "/api/session", { message: ch.body.message, ticket: ch.body.ticket, signature: await key.signMessage(ch.body.message) });
    }
    ctx = { upstream, server, call, signIn, ownerUp, bizUp, strangerUp, ownerKey, accessKey, bizKey, bizAccess, staff, strangerKey, register, regAddr, factory, pinned, dir, config, setAccountService: (up) => { accountServiceUp = up; }, setCartrace: (a, on) => (on ? withoutCartrace.delete(a) : withoutCartrace.add(a)) };
  });

  after(() => ctx && ctx.server.close());

  describe("helpers", () => {
    it("normalizes VINs and checks the check digit only as a warning", () => {
      expect(normalizeVin(" 1m8gdm9a-xkp042788 ")).to.equal(VIN);
      expect(normalizeVin("1M8GDM9AXKP04278")).to.equal(null); // 16 characters
      expect(normalizeVin("1M8GDM9AXKP04278O")).to.equal(null); // O is not allowed
      expect(checkDigit(VIN)).to.equal("ok");
      expect(checkDigit("1M8GDM9A1KP042788")).to.equal("mismatch");
    });
    it("accepts only encrypted payloads", () => {
      expect(checkPayload("data", envelope()).ok).to.equal(true);
      expect(checkPayload("data", envelope({ kid: "reg:1" })).ok).to.equal(true);
      expect(checkPayload("data", envelope({ km: 12000 })).problem).to.equal("fields");
      expect(checkPayload("data", envelope({ iv: b64url(8) })).problem).to.equal("ciphertext");
      expect(checkPayload("data", Buffer.from('{"plate":"AB123CD"}')).problem).to.equal("fields");
      expect(checkPayload("file", Buffer.concat([Buffer.from("CTF1"), ethers.randomBytes(40)])).ok).to.equal(true);
      expect(checkPayload("file", Buffer.from([0xff, 0xd8, 0xff, ...ethers.randomBytes(60)])).problem).to.equal("not_encrypted");
      expect(checkPayload("other", envelope()).problem).to.equal("purpose");
    });
    it("writes the sign-in message CarTrace declares", () => {
      const { message } = S.challenge({ key: "k".repeat(40), domain: "cartrace.chainintegrate.it", origin: ORIGIN, chainId: 42, address: ethers.ZeroAddress });
      const p = S.parse(message);
      expect(p.domain).to.equal("cartrace.chainintegrate.it");
      expect(message.split("\n")[3]).to.equal("Sign in to CarTrace.");
      expect(Date.parse(p.expires) - Date.parse(p.issued)).to.equal(7 * 24 * 3600 * 1000);
    });
  });

  describe("sign-in", () => {
    it("opens a session for a ChainIntegrate Account, with a secure cookie", async () => {
      const r = await ctx.signIn(ctx.ownerUp, ctx.ownerKey);
      expect(r.status).to.equal(200);
      expect(r.body.account).to.equal(await ctx.ownerUp.getAddress());
      expect(r.body.administrator).to.equal(true);
      expect(r.setCookie).to.match(/HttpOnly; Secure; SameSite=Strict/).and.match(/Path=\/api\//);
      ctx.ownerCookie = r.cookie;
    });
    it("tells an access computer's session from an administrator's", async () => {
      const r = await ctx.signIn(ctx.ownerUp, ctx.accessKey);
      expect(r.status).to.equal(200);
      expect(r.body.administrator).to.equal(false);
    });
    it("refuses an account the account service did not create", async () => {
      const r = await ctx.signIn(ctx.strangerUp, ctx.strangerKey);
      expect(r.status).to.equal(403);
      expect(r.body.error).to.equal("not_an_account");
    });
    it("refuses an account without CarTrace among its projects, at sign-in and on writes", async () => {
      const owner = await ctx.ownerUp.getAddress();
      const before = await ctx.signIn(ctx.ownerUp, ctx.accessKey);
      ctx.setCartrace(owner, false);
      try {
        let r = await ctx.signIn(ctx.ownerUp, ctx.ownerKey);
        expect([r.status, r.body.error]).to.deep.equal([403, "cartrace_not_enabled"]);
        r = await ctx.call("POST", "/api/vehicle-id", { vin: VIN }, { cookie: before.cookie }); // an earlier session
        expect([r.status, r.body.error]).to.deep.equal([403, "cartrace_not_enabled"]);
        r = await ctx.call("GET", "/api/me", null, { cookie: before.cookie });
        expect([r.status, r.body.error]).to.deep.equal([403, "cartrace_not_enabled"]);
      } finally { ctx.setCartrace(owner, true); }
    });
    it("reads the account service's projects", () => {
      const { readAnswer } = require("../../api/lib/accounts");
      expect(readAnswer({ account: true, projects: null })).to.deep.equal({ account: true, cartrace: true });
      expect(readAnswer({ account: true })).to.deep.equal({ account: true, cartrace: true });
      expect(readAnswer({ account: true, projects: ["gastrace", "cartrace"] })).to.deep.equal({ account: true, cartrace: true });
      expect(readAnswer({ account: true, projects: ["gastrace"] })).to.deep.equal({ account: true, cartrace: false });
      expect(readAnswer({ account: false, projects: null })).to.deep.equal({ account: false, cartrace: false });
    });
    it("refuses a key that is not the account's", async () => {
      const r = await ctx.signIn(ctx.ownerUp, ctx.strangerKey);
      expect([r.status, r.body.error]).to.deep.equal([401, "bad_signature"]);
    });
    it("refuses a changed message, a reused one and a forged ticket", async () => {
      const ch = await ctx.call("POST", "/api/session/challenge", { address: await ctx.ownerUp.getAddress() });
      const changed = ch.body.message.replace("Sign in to CarTrace.", "Sign in to CarTrace!");
      let r = await ctx.call("POST", "/api/session", { message: changed, ticket: ch.body.ticket, signature: await ctx.ownerKey.signMessage(changed) });
      expect(r.body.error).to.equal("bad_ticket");
      const sig = await ctx.ownerKey.signMessage(ch.body.message);
      r = await ctx.call("POST", "/api/session", { message: ch.body.message, ticket: ch.body.ticket, signature: sig });
      expect(r.status).to.equal(200);
      r = await ctx.call("POST", "/api/session", { message: ch.body.message, ticket: ch.body.ticket, signature: sig });
      expect(r.body.error).to.equal("used");
      const [t] = ch.body.ticket.split(".");
      r = await ctx.call("POST", "/api/session", { message: ch.body.message, ticket: `${t}.AAAA`, signature: sig });
      expect(r.body.error).to.equal("bad_ticket");
    });
    it("answers 'try later' when the account service does not answer", async () => {
      ctx.setAccountService(false);
      const r = await ctx.signIn(ctx.bizUp, ctx.bizKey); // not cached by the stand-in
      ctx.setAccountService(true);
      expect([r.status, r.body.error]).to.deep.equal([503, "account_service_unavailable"]);
    });
    it("refuses requests without the API's header or from another site, and a forged cookie", async () => {
      let r = await ctx.call("POST", "/api/session/challenge", { address: await ctx.ownerUp.getAddress() }, { headers: { "x-cartrace": "0" } });
      expect(r.body.problem).to.equal("headers");
      r = await ctx.call("POST", "/api/session/challenge", { address: await ctx.ownerUp.getAddress() }, { headers: { origin: "https://evil.example" } });
      expect([r.status, r.body.error]).to.deep.equal([403, "origin"]);
      r = await ctx.call("GET", "/api/me", null, { cookie: ctx.ownerCookie.replace(/.$/, (c) => (c === "A" ? "B" : "A")) });
      expect([r.status, r.body.error]).to.deep.equal([401, "no_session"]);
      r = await ctx.call("GET", "/api/me");
      expect(r.status).to.equal(401);
    });
    it("ends a session", async () => {
      const r = await ctx.call("POST", "/api/session/end", {}, { cookie: ctx.ownerCookie });
      expect(r.setCookie).to.match(/Max-Age=0/);
    });
  });

  describe("owners", () => {
    it("shows the cars and the limit", async () => {
      const r = await ctx.call("GET", "/api/me", null, { cookie: ctx.ownerCookie });
      expect(r.body).to.include({ cars: 1, carLimit: 1, administrator: true });
      expect(r.body.registers).to.deep.equal([]);
    });
    it("refuses the VIN's code beyond the private limit of cars", async () => {
      const r = await ctx.call("POST", "/api/vehicle-id", { vin: VIN }, { cookie: ctx.ownerCookie });
      expect([r.status, r.body.error, r.body.carLimit]).to.deep.equal([403, "car_limit", 1]);
    });
    it("stores encrypted data and files, and refuses anything in clear", async () => {
      let r = await ctx.call("POST", "/api/files", { purpose: "data", data: envelope().toString("base64") }, { cookie: ctx.ownerCookie });
      expect(r.status).to.equal(200);
      expect(r.body.uri).to.equal(`ipfs://${r.body.cid}`);
      expect(r.body.keccak256).to.equal(ethers.keccak256(ctx.pinned.at(-1)));
      r = await ctx.call("POST", "/api/files", { purpose: "file", data: Buffer.concat([Buffer.from("CTF1"), ethers.randomBytes(100)]).toString("base64") }, { cookie: ctx.ownerCookie });
      expect(r.status).to.equal(200);
      r = await ctx.call("POST", "/api/files", { purpose: "data", data: Buffer.from('{"vin":"' + VIN + '"}').toString("base64") }, { cookie: ctx.ownerCookie });
      expect([r.status, r.body.error]).to.deep.equal([400, "bad_payload"]);
      r = await ctx.call("POST", "/api/files", { purpose: "data", data: envelope().toString("base64") });
      expect(r.status).to.equal(401);
      const ledger = fs.readFileSync(path.join(ctx.dir, "pins.jsonl"), "utf8");
      expect(ledger).to.not.include(VIN);
      expect(ledger.trim().split("\n")).to.have.length(2);
    });
    it("keeps to the daily limit of uploads", async () => {
      let r;
      for (let i = 0; i < 3; i++) r = await ctx.call("POST", "/api/files", { purpose: "data", data: envelope().toString("base64") }, { cookie: ctx.ownerCookie });
      expect([r.status, r.body.error]).to.deep.equal([429, "daily_limit"]);
    });
  });

  describe("businesses", () => {
    it("an administrator of an active register is a business: its registers, no car limit, the VIN's code", async () => {
      const s = await ctx.signIn(ctx.bizUp, ctx.bizKey);
      ctx.bizCookie = s.cookie;
      const me = await ctx.call("GET", "/api/me", null, { cookie: s.cookie });
      expect(me.body.carLimit).to.equal(null);
      expect(me.body.registers).to.have.length(1);
      expect(me.body.registers[0]).to.include({ address: ctx.regAddr, name: "Officina Rossi", role: 1, active: true });
      const a = await ctx.call("POST", "/api/vehicle-id", { vin: VIN }, { cookie: s.cookie });
      const b = await ctx.call("POST", "/api/vehicle-id", { vin: "1m8 gdm9a xkp042788" }, { cookie: s.cookie });
      expect(a.body.vehicleId).to.match(/^0x[0-9a-f]{64}$/).and.equal(b.body.vehicleId);
      expect(a.body.checkDigit).to.equal("ok");
    });
    it("an access computer of the same account keeps the owners' limits", async () => {
      const s = await ctx.signIn(ctx.bizUp, ctx.bizAccess);
      const me = await ctx.call("GET", "/api/me", null, { cookie: s.cookie });
      expect(me.body.carLimit).to.equal(1);
      expect(me.body.registers).to.have.length(1);
    });
    async function operatorUpload(key, over = {}) {
      const data = envelope();
      const o = { register: ctx.regAddr, key: key.address, nonce: Buffer.from(ethers.randomBytes(16)).toString("hex"), validUntil: new Date(Date.now() + 600000).toISOString(), ...over };
      const msg = uploadMessage({ domain: "cartrace.chainintegrate.it", register: o.register, contentHash: ethers.keccak256(data), nonce: o.nonce, validUntil: o.validUntil });
      o.signature = over.signature || (await key.signMessage(msg));
      return { body: { purpose: "data", data: data.toString("base64"), operator: o }, res: await ctx.call("POST", "/api/files", { purpose: "data", data: data.toString("base64"), operator: o }) };
    }
    it("a staff phone uploads with its own signature, once per signature", async () => {
      const { body, res } = await operatorUpload(ctx.staff);
      expect(res.status).to.equal(200);
      const again = await ctx.call("POST", "/api/files", body);
      expect(again.body.error).to.equal("used");
    });
    it("refuses a key that is not the register's operator, and a validity over an hour", async () => {
      let { res } = await operatorUpload(ctx.strangerKey, { key: ctx.strangerKey.address });
      expect([res.status, res.body.error]).to.deep.equal([403, "not_an_operator"]);
      ({ res } = await operatorUpload(ctx.staff, { validUntil: new Date(Date.now() + 2 * 3600000).toISOString() }));
      expect(res.body.problem).to.equal("validUntil");
    });
    it("an ended register stops serving its staff and its owner's business limits", async () => {
      await ctx.factory.setActiveUntil(ctx.regAddr, BigInt(await time.latest()) + 5n);
      await time.increase(10);
      const { res } = await operatorUpload(ctx.staff);
      expect([res.status, res.body.error]).to.deep.equal([403, "register_not_active"]);
      const me = await ctx.call("GET", "/api/me", null, { cookie: ctx.bizCookie });
      expect(me.body.carLimit).to.equal(1);
      expect(me.body.registers[0].active).to.equal(false);
    });
  });

  describe("reading the network (/api/rpc)", () => {
    it("has its own limit: a page's many readings do not use up the one of the other requests", async () => {
      const limits = ctx.config.limits;
      const before = { ...limits };
      Object.assign(limits, { perIpPerMinute: 3, rpcPerIpPerMinute: 5 });
      try {
        const headers = { "x-real-ip": "203.0.113.77" };
        const statuses = [];
        for (let i = 0; i < 6; i++) statuses.push((await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: i, method: "eth_chainId", params: [] }, { headers })).status);
        expect(statuses).to.deep.equal([200, 200, 200, 200, 200, 429]);
        const others = [];
        for (let i = 0; i < 4; i++) others.push((await ctx.call("POST", "/api/keys/public", { account: ethers.ZeroAddress }, { headers })).status);
        expect(others).to.deep.equal([401, 401, 401, 429]);
      } finally { delete limits.rpcPerIpPerMinute; Object.assign(limits, before); }
    });
    it("forwards a reading to ChainIntegrate's node, whose URL never leaves the server", async () => {
      const r = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 7, method: "eth_chainId", params: [] });
      expect(r.body).to.deep.equal({ jsonrpc: "2.0", id: 7, result: "0x2a" });
      expect(ctx.upstream.at(-1).url).to.equal("https://rpc.chainintegrate.it/rpc/SECRET");
      expect(JSON.stringify(r.body)).to.not.include("SECRET");
      const e = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 8, method: "eth_call", params: [{ to: ethers.ZeroAddress, data: "0x" }, "latest"] });
      expect(e.body.error).to.deep.equal({ code: 3, message: "execution reverted", data: "0x1234" });
    });
    it("refuses writing, batches, wide log ranges and requests without the API's header", async () => {
      let r = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: ["0x00"] });
      expect([r.status, r.body.problem]).to.deep.equal([400, "rpc_method"]);
      r = await ctx.call("POST", "/api/rpc", [{ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }]);
      expect(r.status).to.equal(400);
      r = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ address: ethers.ZeroAddress, fromBlock: "0x0", toBlock: "0x186a1" }] });
      expect(r.body.problem).to.equal("rpc_logs_range");
      r = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ fromBlock: "0x0", toBlock: "0x10" }] });
      expect(r.body.problem).to.equal("rpc_logs_range");
      r = await ctx.call("POST", "/api/rpc", { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }, { headers: { "x-cartrace": "0" } });
      expect(r.body.problem).to.equal("headers");
    });
  });

  describe("the node's key", () => {
    it("never appears in an answer or in the log when the node fails", async () => {
      const rpc = "https://rpc.chainintegrate.it/rpc/NODEKEY0123456789";
      const logs = [];
      const failing = async () => { throw new Error(`server response 403 Forbidden (request={  }, info={ "requestUrl": "${rpc}" })`); };
      const app = createApp({
        config: { ...ctx.config, rpc },
        chain: { isValidSignature: failing, isAdministrator: failing, carsOf: failing, registersOf: failing, operatorOf: failing },
        isAccount: async () => true, ipfsAdd: failing, ledger: { append() {} },
        log: { error: (...a) => logs.push(a.join(" ")) },
        fetchImpl: failing,
      });
      const server = app.server().listen(0, "127.0.0.1");
      await new Promise((r) => server.once("listening", r));
      const base = `http://127.0.0.1:${server.address().port}`;
      const h = { "content-type": "application/json", "x-cartrace": "1", cookie: ctx.ownerCookie };
      const answers = [];
      for (const [route, body] of [["/api/me", null], ["/api/rpc", { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }], ["/api/files", { purpose: "data", data: envelope().toString("base64") }]]) {
        const res = await fetch(base + route, body ? { method: "POST", headers: h, body: JSON.stringify(body) } : { headers: h });
        answers.push(res.status + " " + (await res.text()));
      }
      server.close();
      expect(logs.join("\n")).to.include("<node>");
      expect(answers.join("\n") + logs.join("\n")).to.not.include("NODEKEY0123456789");
    });
  });

  describe("logbook keys (/api/keys)", () => {
    const C = require("../../site/lib/crypto");
    let rec;
    before(async () => { rec = (await C.createLogbookKey("password del libretto")).record; });
    it("stores the owner's record, which it cannot open, and keeps every version", async () => {
      let r = await ctx.call("GET", "/api/keys", null, { cookie: ctx.ownerCookie });
      expect([r.status, r.body.error]).to.deep.equal([404, "no_key"]);
      r = await ctx.call("POST", "/api/keys", { record: rec }, { cookie: ctx.ownerCookie });
      expect(r.body.stored).to.equal("created");
      const changed = await C.changePassword(rec, "password del libretto", "un'altra password lunga");
      r = await ctx.call("POST", "/api/keys", { record: changed }, { cookie: ctx.ownerCookie });
      expect(r.body.stored).to.equal("updated");
      r = await ctx.call("GET", "/api/keys", null, { cookie: ctx.ownerCookie });
      expect(r.body.versions).to.equal(2);
      await C.unlockWithPassword(r.body.record, "un'altra password lunga");
      r = await ctx.call("GET", "/api/keys/history", null, { cookie: ctx.ownerCookie });
      expect(r.body.records).to.have.length(2);
      await C.unlockWithPassword(r.body.records[0], "password del libretto");
    });
    it("refuses a different key, a malformed record and requests without a session", async () => {
      const other = (await C.createLogbookKey("altra chiave lunga")).record;
      let r = await ctx.call("POST", "/api/keys", { record: other }, { cookie: ctx.ownerCookie });
      expect([r.status, r.body.error]).to.deep.equal([409, "public_key_changed"]);
      r = await ctx.call("POST", "/api/keys", { record: { ...rec, secret: "x" } }, { cookie: ctx.ownerCookie });
      expect(r.body.problem).to.equal("fields");
      r = await ctx.call("POST", "/api/keys", { record: rec });
      expect(r.status).to.equal(401);
    });
    it("answers an account's public key to whoever is signed in", async () => {
      const r = await ctx.call("POST", "/api/keys/public", { account: await ctx.ownerUp.getAddress() }, { cookie: ctx.bizCookie });
      expect(r.body.publicKey).to.equal(rec.publicKey);
      const none = await ctx.call("POST", "/api/keys/public", { account: ethers.Wallet.createRandom().address }, { cookie: ctx.bizCookie });
      expect(none.status).to.equal(404);
    });
  });

  describe("finding who receives a car (/api/profiles)", () => {
    it("searches the profile index and says who can receive a car (a logbook key)", async () => {
      const C = require("../../site/lib/crypto");
      const owner = await ctx.ownerUp.getAddress(), biz = await ctx.bizUp.getAddress();
      const app = createApp({
        config: { ...ctx.config, dataDir: ctx.dir }, chain: {}, isAccount: async () => true, ipfsAdd: async () => "", ledger: { append() {} }, log: { error() {} },
        profiles: { search: async () => [{ address: owner, name: "Simone", tag: "@Simone#" + owner.slice(2, 6).toLowerCase(), picture: null }, { address: biz, name: "Officina", tag: "@Officina#x", picture: null }], byAddress: async (x) => ({ address: x, name: "Simone", tag: "@Simone#abcd", picture: null }) },
      });
      const server = app.server().listen(0, "127.0.0.1");
      await new Promise((r) => server.once("listening", r));
      const base = `http://127.0.0.1:${server.address().port}`;
      const h = { "content-type": "application/json", "x-cartrace": "1", cookie: ctx.bizCookie };
      const r = await (await fetch(base + "/api/profiles/search", { method: "POST", headers: h, body: JSON.stringify({ q: "Si" }) })).json();
      const short = await fetch(base + "/api/profiles/search", { method: "POST", headers: h, body: JSON.stringify({ q: "S" }) });
      const me = await (await fetch(base + "/api/profiles/me", { headers: h })).json();
      const none = await fetch(base + "/api/profiles/search", { method: "POST", headers: { ...h, cookie: "" }, body: JSON.stringify({ q: "Simone" }) });
      server.close();
      // The owner made a logbook key earlier in these tests; the business did not, and is the one asking.
      expect(r.profiles.map((p) => [p.name, p.canReceive, p.you])).to.deep.equal([["Simone", true, false], ["Officina", false, true]]);
      expect(short.status).to.equal(400);
      expect(me.tag).to.equal("@Simone#abcd");
      expect(none.status).to.equal(401);
      void C;
    });
  });
});
