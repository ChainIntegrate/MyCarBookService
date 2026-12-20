// CarTrace's relayer (relay/) against the real contracts on a local chain: what businesses sign is sent and paid
// by the relayer's own key; everything else is refused before any gas is spent.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { createRelayer } = require("../../relay/relay");

const ADMIN_PERMS = 0x7f3f06n;
const ACCESS_PERMS = 0x800n | 0x40000n | 0x200000n | 0x400000n;
const V = [{ name: "nonce", type: "uint256" }, { name: "validFrom", type: "uint256" }, { name: "deadline", type: "uint256" }];
const TYPES = {
  RecordService: [{ name: "signer", type: "address" }, { name: "payloadHash", type: "bytes32" }, ...V],
  ShareRecordKey: [{ name: "signer", type: "address" }, { name: "recordId", type: "bytes32" }, { name: "wrapHash", type: "bytes32" }, ...V],
  IssueVehicle: [{ name: "signer", type: "address" }, { name: "vehicleId", type: "bytes32" }, { name: "contentHash", type: "bytes32" }, { name: "recordRefHash", type: "bytes32" }, ...V],
  SetOperator: [{ name: "operator", type: "address" }, { name: "enabled", type: "bool" }, ...V],
  TransferOwnership: [{ name: "newOwner", type: "address" }, ...V],
  CancelOwnershipTransfer: [{ name: "pendingOwner", type: "address" }, ...V],
};
let nonce = 1n;

describe("CarTrace relayer", function () {
  this.timeout(60000);
  let c;

  async function validity(seconds = 3600) {
    const now = BigInt(await time.latest());
    return { nonce: nonce++, validFrom: now - 60n, deadline: now + BigInt(seconds) };
  }
  async function sign(wallet, registry, typeName, value) {
    const { chainId } = await ethers.provider.getNetwork();
    return wallet.signTypedData({ name: "MyCarBookServiceRegistry", version: "1", chainId, verifyingContract: await registry.getAddress() }, { [typeName]: TYPES[typeName] }, value);
  }
  const str = (v) => ({ nonce: v.nonce.toString(), validFrom: v.validFrom.toString(), deadline: v.deadline.toString() });
  async function post(body, headers = {}) {
    const res = await fetch(`${c.base}/relay/op`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  }
  async function confirmed(hash) {
    for (let i = 0; i < 100; i++) {
      const r = await (await fetch(`${c.base}/relay/status?hash=${hash}`)).json();
      if (r.state !== "pending") return r;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("still pending");
  }
  async function recordBody(registry, signerWallet, signerAddr, over = {}) {
    const payload = {
      recordId: ethers.hexlify(ethers.randomBytes(32)), vehicleId: ethers.id("VIN-1"), serviceDate: String(await time.latest() - 3600),
      kmCommitment: ethers.id("km"), contentHash: ethers.id("content"), contentRef: ethers.hexlify(ethers.toUtf8Bytes("ipfs://QmRecord")), corrects: ethers.ZeroHash, ...over,
    };
    const v = await validity();
    const payloadHash = await registry.hashPayload(payload);
    const sig = await sign(signerWallet, registry, "RecordService", { signer: signerAddr, payloadHash, ...v });
    return { registry: await registry.getAddress(), method: "recordService", args: [payload, signerAddr, str(v), sig] };
  }

  before(async () => {
    const [deployer, relayerSigner, poor] = await ethers.getSigners();
    const adminKey = ethers.Wallet.createRandom();
    const accessKey = ethers.Wallet.createRandom();
    const staff = ethers.Wallet.createRandom();
    const stranger = ethers.Wallet.createRandom();
    const MUP = await ethers.getContractFactory("MockUniversalProfile");
    const dealerUp = await MUP.deploy([adminKey.address, accessKey.address], [ADMIN_PERMS, ACCESS_PERMS]);
    const newOwnerUp = await MUP.deploy([stranger.address], [ADMIN_PERMS]);
    const factory = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy(deployer.address);
    const vehicles = await (await ethers.getContractFactory("VehicleRegistry")).deploy("MyCarBook Vehicles", "MCBV", deployer.address, await factory.getAddress());
    await factory.setVehicleRegistry(await vehicles.getAddress());
    const until = BigInt(await time.latest()) + 365n * 86400n;
    const make = async (salt, role, name) => {
      const a = await factory.predictRegistryAddress(ethers.id(salt));
      await factory.createRegistry(ethers.id(salt), await dealerUp.getAddress(), role, name, salt.toUpperCase().slice(0, 6), until);
      return ethers.getContractAt("ServiceRegistry", a);
    };
    const dealer = await make("dealer", 4, "Rossi Auto");
    const workshop = await make("workshop", 1, "Officina Bianchi");
    // A look-alike register, not made by the factory.
    const fakeImpl = await (await ethers.getContractFactory("ServiceRegistry")).deploy();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-relay-"));
    const mails = [];
    const config = { factory: await factory.getAddress(), chainId: 31337, stateFile: path.join(dir, "journal.json"), minBalanceWarn: "0.5", receiptPollMs: 20, limits: { perRegistryPerDay: 6, perIpPerMinute: 1000 },
      handoverAlerts: { [await dealer.getAddress()]: ["ufficio@rossiauto.example"] } };
    const accountService = { down: false, without: new Set() }; // accounts whose projects leave CarTrace out
    const checkAccount = async (a) => {
      if (accountService.down) throw new Error("down");
      return { account: true, cartrace: !accountService.without.has(ethers.getAddress(a)) };
    };
    const relayer = createRelayer({ provider: ethers.provider, wallet: relayerSigner, config, sendMail: async (m) => { mails.push(m); }, logger: () => {}, checkAccount });
    await new Promise((r) => relayer.server.listen(0, "127.0.0.1", r));
    c = { accountService, base: `http://127.0.0.1:${relayer.server.address().port}`, relayer, config, factory, vehicles, dealer, workshop, fakeImpl, dealerUp, newOwnerUp, adminKey, accessKey, staff, stranger, relayerSigner, poor, mails, dir };
  });
  after(() => c && c.relayer.server.close());

  it("tells its address, chain and what it sends", async () => {
    const r = await (await fetch(`${c.base}/relay/info`)).json();
    expect(r.relayer).to.equal(c.relayerSigner.address);
    expect(r.methods).to.include.members(["recordService", "issueVehicle", "setOperatorSigned"]).and.not.include("setDataSigned");
  });

  it("authorizes a staff phone signed by an administrator of the business's account, and pays for it", async () => {
    const v = await validity();
    const sig = await sign(c.adminKey, c.workshop, "SetOperator", { operator: c.staff.address, enabled: true, ...v });
    const before = await ethers.provider.getBalance(c.relayerSigner.address);
    const r = await post({ registry: await c.workshop.getAddress(), method: "setOperatorSigned", args: [c.staff.address, true, str(v), sig] });
    expect(r.status).to.equal(200);
    expect((await confirmed(r.body.hash)).state).to.equal("confirmed");
    expect(await c.workshop.isOperator(c.staff.address)).to.equal(true);
    expect(await ethers.provider.getBalance(c.relayerSigner.address)).to.be.lessThan(before);
  });

  it("refuses the same from an access computer, with the register's reason, before sending", async () => {
    const v = await validity();
    const sig = await sign(c.accessKey, c.workshop, "SetOperator", { operator: c.stranger.address, enabled: true, ...v });
    const r = await post({ registry: await c.workshop.getAddress(), method: "setOperatorSigned", args: [c.stranger.address, true, str(v), sig] });
    expect(r.status).to.equal(400);
    expect(r.body.detail.error).to.match(/^[A-Z]\w+$/);
    expect(await c.workshop.isOperator(c.stranger.address)).to.equal(false);
  });

  it("sends a staff phone's service record, once", async () => {
    const body = await recordBody(c.workshop, c.staff, c.staff.address);
    const r = await post(body);
    expect(r.status).to.equal(200);
    expect((await confirmed(r.body.hash)).state).to.equal("confirmed");
    expect((await c.workshop.recordOf(body.args[0].recordId)).signer).to.equal(c.staff.address);
    const again = await post(body);
    expect(again.body).to.deep.equal({ hash: r.body.hash, repeated: true });
  });

  it("refuses a signer that is not the owner nor an authorized phone, and a register not made by the factory", async () => {
    let r = await post(await recordBody(c.workshop, c.stranger, c.stranger.address));
    expect([r.status, r.body.error]).to.deep.equal([403, "signer: not the owner nor an authorized phone"]);
    const body = await recordBody(c.workshop, c.staff, c.staff.address);
    r = await post({ ...body, registry: await c.fakeImpl.getAddress() });
    expect([r.status, r.body.error]).to.deep.equal([403, "registry: not a CarTrace register"]);
  });

  it("refuses methods it does not send, malformed arguments and other sites", async () => {
    let r = await post({ registry: await c.workshop.getAddress(), method: "setDataSigned", args: [] });
    expect(r.status).to.equal(400);
    r = await post({ registry: await c.workshop.getAddress(), method: "toString", args: [] });
    expect(r.status).to.equal(400);
    r = await post({ registry: await c.workshop.getAddress(), method: "setOperatorSigned", args: ["0x12", true, { nonce: "1", validFrom: "0", deadline: "1" }, "0x00"] });
    expect(r.body.error).to.equal("args: malformed");
    r = await post({ registry: await c.workshop.getAddress(), method: "setOperatorSigned", args: [] }, { origin: "https://evil.example" });
    expect([r.status, r.body.error]).to.deep.equal([403, "origin not allowed"]);
  });

  it("issues a certified car for a dealer, signed by an administrator; refuses it for a workshop", async () => {
    const v = await validity();
    const recordRef = ethers.hexlify(ethers.toUtf8Bytes("ipfs://QmCar"));
    const vehicleId = ethers.id("VIN-CERT");
    const sig = await sign(c.adminKey, c.dealer, "IssueVehicle", { signer: await c.dealerUp.getAddress(), vehicleId, contentHash: ethers.id("car"), recordRefHash: ethers.keccak256(recordRef), ...v });
    const r = await post({ registry: await c.dealer.getAddress(), method: "issueVehicle", args: [vehicleId, ethers.id("car"), recordRef, await c.dealerUp.getAddress(), str(v), sig] });
    expect(r.status).to.equal(200);
    expect((await confirmed(r.body.hash)).state).to.equal("confirmed");
    expect(await c.vehicles.verifiedTokenOf(vehicleId)).to.not.equal(ethers.ZeroHash);
    const w = await post({ registry: await c.workshop.getAddress(), method: "issueVehicle", args: [vehicleId, ethers.id("car"), recordRef, await c.dealerUp.getAddress(), str(v), sig] });
    expect([w.status, w.body.error]).to.deep.equal([403, "this register's role cannot issue certified cars"]);
  });

  it("starts a handover through the relayer and e-mails the register's addresses and ChainIntegrate", async () => {
    const v = await validity();
    const newOwner = await c.newOwnerUp.getAddress();
    const sig = await sign(c.adminKey, c.dealer, "TransferOwnership", { newOwner, ...v });
    const r = await post({ registry: await c.dealer.getAddress(), method: "transferOwnershipSigned", args: [newOwner, str(v), sig] });
    expect((await confirmed(r.body.hash)).state).to.equal("confirmed");
    c.config.watchFromBlock = (await ethers.provider.getBlockNumber()) - 3;
    await c.relayer.watchHandovers();
    const alerts = c.mails.filter((m) => /cessione/.test(m.subject));
    expect(alerts).to.have.length(2);
    expect(alerts[0].to).to.equal("ufficio@rossiauto.example");
    expect(alerts[0].text).to.include(newOwner);
    expect(alerts[1].to).to.equal(undefined); // ChainIntegrate (NOTIFICATION_EMAIL)
    // and it is cancelled the same way
    const v2 = await validity();
    const sig2 = await sign(c.adminKey, c.dealer, "CancelOwnershipTransfer", { pendingOwner: newOwner, ...v2 });
    const r2 = await post({ registry: await c.dealer.getAddress(), method: "cancelOwnershipTransferSigned", args: [newOwner, str(v2), sig2] });
    expect((await confirmed(r2.body.hash)).state).to.equal("confirmed");
  });

  it("refuses new records of a register whose account does not have CarTrace", async () => {
    const owner = await c.workshop.owner();
    c.accountService.without.add(owner);
    try {
      let r = await post(await recordBody(c.workshop, c.staff, c.staff.address));
      expect([r.status, r.body.error]).to.deep.equal([403, "this register's account does not have CarTrace"]);
      c.accountService.without.delete(owner);
      c.accountService.down = true;
      r = await post(await recordBody(c.workshop, c.staff, c.staff.address));
      expect([r.status, r.body.error]).to.deep.equal([503, "the account service does not answer, try again shortly"]);
    } finally { c.accountService.without.delete(owner); c.accountService.down = false; }
  });

  it("keeps to the register's daily limit", async () => {
    let r;
    for (let i = 0; i < 6; i++) {
      r = await post(await recordBody(c.workshop, c.staff, c.staff.address));
      if (r.status !== 200) break;
    }
    expect([r.status, r.body.error]).to.deep.equal([429, "this register reached its daily limit of operations"]);
  });

  it("stops new records of an ended register, still hands record keys over", async () => {
    // A fresh register within its limits, then ended.
    const until = BigInt(await time.latest()) + 3600n;
    const addr = await c.factory.predictRegistryAddress(ethers.id("ending"));
    await c.factory.createRegistry(ethers.id("ending"), await c.dealerUp.getAddress(), 1, "Gommista Verdi", "VERDI", until);
    const ending = await ethers.getContractAt("ServiceRegistry", addr);
    const body = await recordBody(ending, c.adminKey, await c.dealerUp.getAddress());
    expect((await confirmed((await post(body)).body.hash)).state).to.equal("confirmed");
    await time.increase(7200);
    const r = await post(await recordBody(ending, c.adminKey, await c.dealerUp.getAddress()));
    expect([r.status, r.body.error]).to.deep.equal([403, "the register's authorization has ended"]);
    const v = await validity();
    const wrap = ethers.hexlify(ethers.randomBytes(80));
    const recordId = body.args[0].recordId;
    const sig = await sign(c.adminKey, ending, "ShareRecordKey", { signer: await c.dealerUp.getAddress(), recordId, wrapHash: ethers.keccak256(wrap), ...v });
    const s = await post({ registry: addr, method: "shareRecordKey", args: [recordId, wrap, await c.dealerUp.getAddress(), str(v), sig] });
    expect(s.status).to.equal(200);
    expect((await confirmed(s.body.hash)).state).to.equal("confirmed");
  });

  it("keeps what it sent across a restart", async () => {
    const j = JSON.parse(fs.readFileSync(path.join(c.dir, "journal.json"), "utf8"));
    expect(j.ops.length).to.be.greaterThan(3);
    const again = createRelayer({ provider: ethers.provider, wallet: c.relayerSigner, config: c.config, logger: () => {} });
    await new Promise((r) => again.server.listen(0, "127.0.0.1", r));
    const st = await (await fetch(`http://127.0.0.1:${again.server.address().port}/relay/status?hash=${j.ops[0].hash}`)).json();
    again.server.close();
    expect(st.state).to.equal("confirmed");
  });

  it("e-mails ChainIntegrate when its balance is low", async () => {
    const low = createRelayer({ provider: ethers.provider, wallet: c.relayerSigner, config: { ...c.config, stateFile: null, minBalanceWarn: "1000000" }, sendMail: async (m) => c.mails.push(m), logger: () => {} });
    expect(await low.checkBalance()).to.equal(true);
    expect(c.mails.at(-1).subject).to.equal("CarTrace relayer: low balance");
  });

  it("ships the contracts' current ABIs", () => {
    for (const n of ["ServiceRegistry", "ServiceRegistryFactory"]) {
      const built = require(`../../artifacts/contracts/service/${n}.sol/${n}.json`).abi;
      expect(require(`../../relay/abi/${n}.json`)).to.deep.equal(built);
    }
  });
});

describe("CarTrace relayer: the node's key", function () {
  it("never appears in an answer or in the log when the node fails", async () => {
    const http = require("http");
    const node = http.createServer((q, r) => { r.writeHead(403); r.end("forbidden"); });
    await new Promise((ok) => node.listen(0, "127.0.0.1", ok));
    const rpc = `http://127.0.0.1:${node.address().port}/rpc/NODEKEY0123456789`;
    const provider = new ethers.JsonRpcProvider(rpc, 42, { staticNetwork: true });
    const logs = [];
    const relayer = createRelayer({ provider, wallet: ethers.Wallet.createRandom().connect(provider), config: { rpc, factory: ethers.Wallet.createRandom().address, chainId: 42, stateFile: null }, logger: (...a) => logs.push(a.join(" ")) });
    await new Promise((ok) => relayer.server.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${relayer.server.address().port}`;
    const answers = [];
    for (const [route, init] of [["/relay/info", {}], ["/relay/op", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ registry: ethers.Wallet.createRandom().address, method: "setOperatorSigned", args: [] }) }]]) {
      const res = await fetch(base + route, init);
      answers.push(res.status + " " + (await res.text()));
    }
    await relayer.watch();
    await relayer.checkBalance().catch((e) => logs.push("checkBalance threw"));
    relayer.server.close();
    node.close();
    expect(answers.every((a) => /^5\d\d /.test(a))).to.equal(true);
    expect(logs.length).to.be.greaterThan(0);
    expect(answers.join("\n") + logs.join("\n")).to.not.include("NODEKEY0123456789");
    expect(logs.join("\n")).to.include("<node>");
  });
});
