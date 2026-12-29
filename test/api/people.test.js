// People who use a car without owning it (api/lib/people.js) through the API's routes: who may do what, what a sale
// ends, the limits, and what is erased. The registry is a stand-in here, except where the holder is read from it.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createApp } = require("../../api/lib/app");
const { createChain } = require("../../api/lib/chain");
const S = require("../../api/lib/session");

const b64url = (n) => Buffer.from(ethers.randomBytes(n)).toString("base64url");
const data = (n = 64) => Buffer.from(JSON.stringify({ v: 1, alg: "A256GCM", kid: "pending:1", iv: b64url(12), ct: b64url(n) })).toString("base64");
const photo = (n = 100) => Buffer.concat([Buffer.from("CTF1"), Buffer.from(ethers.randomBytes(12 + n))]).toString("base64");
const record = () => ({ v: 1, kind: "cartrace-logbook-key", publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(ethers.randomBytes(64))]).toString("base64url"), created: new Date().toISOString(),
  password: { kdf: "PBKDF2-SHA256", iter: 600000, salt: b64url(16), iv: b64url(12), ct: b64url(150) }, recovery: { lang: "it", iv: b64url(12), ct: b64url(150) } });

describe("CarTrace /api/: people who use a car", function () {
  this.timeout(30000);
  const CAR = ethers.id("car"), OTHER = ethers.id("other car");
  const [owner, driver, friend, stranger, buyer, noKey] = Array.from({ length: 6 }, () => ethers.Wallet.createRandom().address);
  let dir, app, server, base, holders, config, registryDown, refused;

  function start() {
    app = createApp({
      config,
      chain: { registersOf: async () => [], carsOf: async () => 1, holderOf: async (id) => { if (registryDown) throw new Error("down"); return holders.get(id) || null; } },
      isAccount: async (a) => ({ account: true, cartrace: a !== refused }),
      ipfsAdd: async () => { throw new Error("nothing waiting may reach the archive"); },
      ledger: { append() {} }, log: { error() {} },
    });
    return new Promise((r) => { server = app.server().listen(0, "127.0.0.1", () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  }
  const as = (account) => async (route, body) => {
    const cookie = S.setCookie(config.sessionKey, { account, key: account, admin: true, exp: Date.now() + 3600000 }).split(";")[0];
    const res = await fetch(base + "/api/" + route, body === undefined ? { headers: { cookie } } : { method: "POST", headers: { cookie, "content-type": "application/json", "x-cartrace": "1" }, body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  const photosOnDisk = (id = CAR) => { try { return fs.readdirSync(path.join(dir, "people", id)).length; } catch { return 0; } };
  const letIn = async (who, scope = "own") => {
    expect((await as(owner)("people/set", { tokenId: CAR, account: who, scope, card: data() })).status).to.equal(200);
    expect((await as(who)("people/accept", { tokenId: CAR })).status).to.equal(200);
  };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-people-"));
    holders = new Map([[CAR, owner], [OTHER, stranger]]);
    registryDown = false; refused = null;
    config = { sessionKey: "s".repeat(40), dataDir: dir, origin: "https://cartrace.chainintegrate.it", domain: "cartrace.chainintegrate.it", rpc: "http://node.invalid", chainId: 42,
      limits: { perIpPerMinute: 10000, carLimit: 10, invitesPerDay: 100, uploadsPerDay: { owner: 100 }, uploadBytesPerDay: { owner: 1e7 } } };
    await start();
    for (const a of [owner, driver, friend, stranger, buyer]) expect((await as(a)("keys", { record: record() })).status).to.equal(200);
  });
  afterEach(() => server.close());

  it("invites, accepts, sends an entry with a photo; the owner reads it, seals it, and the photo leaves the server", async () => {
    let r = await as(owner)("people/set", { tokenId: CAR, account: driver, scope: "own", card: data() });
    expect(r.result).to.equal("invited");
    r = await as(driver)("people/mine");
    expect(r.uses).to.have.length(1);
    expect([r.uses[0].status, r.uses[0].scope, r.uses[0].owner]).to.deep.equal(["invited", "own", owner]);
    expect(r.uses[0].ownerKey).to.be.a("string");
    // Not before accepting.
    expect((await as(driver)("pending/photo", { tokenId: CAR, data: photo() })).error).to.equal("not_allowed_here");
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).error).to.equal("not_allowed_here");
    await as(driver)("people/accept", { tokenId: CAR });
    const bytes = photo();
    const p = await as(driver)("pending/photo", { tokenId: CAR, data: bytes });
    const e = await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] });
    expect(e.status).to.equal(200);
    expect((await as(owner)("people/mine")).toConfirm).to.deep.equal({ [CAR]: 1 });
    r = await as(owner)("people/list", { tokenId: CAR });
    expect(r.entries.map((x) => [x.id, x.author, x.photos.length])).to.deep.equal([[e.id, driver, 1]]);
    expect(r.people[0].publicKey).to.be.a("string");
    expect((await as(owner)("pending/photo/read", { tokenId: CAR, id: p.id })).data).to.equal(bytes);
    expect((await as(driver)("pending/photo/read", { tokenId: CAR, id: p.id })).data).to.equal(bytes);
    expect(photosOnDisk()).to.equal(1);
    expect((await as(owner)("pending/done", { tokenId: CAR, id: e.id, result: "sealed" })).status).to.equal(200);
    expect(photosOnDisk()).to.equal(0);
    r = await as(driver)("people/mine");
    expect(r.uses[0].entries.map((x) => [x.status, x.photos.length])).to.deep.equal([["sealed", 0]]);
    expect((await as(owner)("people/mine")).toConfirm).to.deep.equal({});
    // Once only.
    expect((await as(owner)("pending/done", { tokenId: CAR, id: e.id, result: "refused" })).status).to.equal(404);
    expect((await as(driver)("pending/withdraw", { tokenId: CAR, id: e.id })).status).to.equal(404);
  });

  it("refuses everyone else on every route", async () => {
    await letIn(driver);
    await as(owner)("people/set", { tokenId: CAR, account: friend, scope: "own", card: data() }); // never accepts
    const p = await as(driver)("pending/photo", { tokenId: CAR, data: photo() });
    const e = await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] });
    for (const who of [stranger, friend, driver]) {
      const c = as(who);
      expect((await c("people/list", { tokenId: CAR })).status, "list").to.equal(403);
      expect((await c("people/set", { tokenId: CAR, account: buyer, scope: "story", card: data() })).status, "set").to.equal(403);
      expect((await c("people/remove", { tokenId: CAR, account: who === driver ? friend : driver })).status, "remove").to.equal(403);
      expect((await c("pending/done", { tokenId: CAR, id: e.id, result: "sealed" })).status, "done").to.equal(403);
    }
    for (const who of [stranger, friend]) {
      const c = as(who);
      expect((await c("pending/photo/read", { tokenId: CAR, id: p.id })).status).to.equal(404);
      expect((await c("pending/add", { tokenId: CAR, file: data(), photos: [p.id] })).status).to.equal(403);
      expect((await c("pending/withdraw", { tokenId: CAR, id: e.id })).status).to.equal(403);
    }
    expect((await as(stranger)("people/accept", { tokenId: CAR })).status).to.equal(404);
    expect((await as(stranger)("people/mine")).uses).to.deep.equal([]);
    // No session at all, and an account that lost CarTrace.
    const bare = await fetch(base + "/api/people/list", { method: "POST", headers: { "content-type": "application/json", "x-cartrace": "1" }, body: JSON.stringify({ tokenId: CAR }) });
    expect(bare.status).to.equal(401);
    refused = driver;
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).error).to.equal("cartrace_not_enabled");
  });

  it("another person's photo cannot be used, nor the same one twice", async () => {
    await letIn(driver); await letIn(friend);
    const p = await as(driver)("pending/photo", { tokenId: CAR, data: photo() });
    expect((await as(friend)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] })).status).to.equal(400);
    expect((await as(friend)("pending/photo/read", { tokenId: CAR, id: p.id })).status).to.equal(404);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id, p.id] })).status).to.equal(400);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] })).status).to.equal(200);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] })).status).to.equal(400);
    expect((await as(owner)("pending/photo/read", { tokenId: CAR, id: "../../keys/x" })).status).to.equal(404);
    expect((await as(owner)("people/list", { tokenId: "../keys" })).status).to.equal(400);
  });

  it("taking someone out stops them at once; what waits stays for the owner; refusing and withdrawing erase the photos", async () => {
    await letIn(driver);
    const add = async () => { const p = await as(driver)("pending/photo", { tokenId: CAR, data: photo() }); return (await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] })).id; };
    const a = await add(), b = await add(), c = await add();
    expect(photosOnDisk()).to.equal(3);
    expect((await as(driver)("pending/withdraw", { tokenId: CAR, id: a })).status).to.equal(200);
    expect(photosOnDisk()).to.equal(2);
    await as(owner)("pending/done", { tokenId: CAR, id: b, result: "refused" });
    expect(photosOnDisk()).to.equal(1);
    expect((await as(driver)("people/mine")).uses[0].entries.map((x) => x.status)).to.deep.equal(["refused", "pending"]);
    expect((await as(owner)("people/remove", { tokenId: CAR, account: driver })).status).to.equal(200);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).status).to.equal(403);
    expect((await as(driver)("people/mine")).uses).to.deep.equal([]);
    const l = await as(owner)("people/list", { tokenId: CAR });
    expect([l.people.length, l.entries.map((x) => x.id)]).to.deep.equal([0, [c]]);
    await as(owner)("pending/done", { tokenId: CAR, id: c, result: "sealed" });
    expect(photosOnDisk()).to.equal(0);
    expect(fs.readdirSync(path.join(dir, "people"))).to.deep.equal([]);
  });

  it("a person leaves by themselves, and an invitation can be declined", async () => {
    await letIn(driver);
    await as(owner)("people/set", { tokenId: CAR, account: friend, scope: "story", card: data() });
    expect((await as(driver)("people/remove", { tokenId: CAR, account: driver })).status).to.equal(200);
    expect((await as(friend)("people/remove", { tokenId: CAR, account: friend })).status).to.equal(200);
    expect((await as(owner)("people/list", { tokenId: CAR })).people).to.deep.equal([]);
  });

  it("changes what a person sees without asking them to accept again", async () => {
    await letIn(driver, "own");
    expect((await as(owner)("people/set", { tokenId: CAR, account: driver, scope: "story", card: data() })).result).to.equal("updated");
    const m = (await as(driver)("people/mine")).uses[0];
    expect([m.scope, m.status]).to.deep.equal(["story", "active"]);
  });

  it("a sale ends every permission and erases what waited, for the seller, the person and the buyer", async () => {
    await letIn(driver);
    const p = await as(driver)("pending/photo", { tokenId: CAR, data: photo() });
    const e = await as(driver)("pending/add", { tokenId: CAR, file: data(), photos: [p.id] });
    holders.set(CAR, buyer);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).status).to.equal(403);
    expect((await as(driver)("people/mine")).uses).to.deep.equal([]);
    expect((await as(owner)("people/list", { tokenId: CAR })).status).to.equal(403);
    expect((await as(owner)("pending/done", { tokenId: CAR, id: e.id, result: "sealed" })).status).to.equal(403);
    const l = await as(buyer)("people/list", { tokenId: CAR });
    expect([l.people, l.entries]).to.deep.equal([[], []]);
    expect(photosOnDisk()).to.equal(0);
    holders.set(CAR, owner); // bought back: nothing comes back with it
    expect((await as(owner)("people/list", { tokenId: CAR })).people).to.deep.equal([]);
  });

  it("the registry not answering erases nothing and lets nobody in", async () => {
    await letIn(driver);
    registryDown = true;
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).status).to.equal(502);
    expect((await as(driver)("people/mine")).status).to.equal(502);
    registryDown = false;
    expect((await as(driver)("people/mine")).uses).to.have.length(1);
  });

  it("survives a restart", async () => {
    await letIn(driver);
    const e = await as(driver)("pending/add", { tokenId: CAR, file: data() });
    await new Promise((r) => { server.close(r); server.closeAllConnections(); });
    await start();
    expect((await as(owner)("people/list", { tokenId: CAR })).entries.map((x) => x.id)).to.deep.equal([e.id]);
  });

  it("keeps to the limits, and accepts only encrypted content", async () => {
    const set = (account, card = data(), scope = "own") => as(owner)("people/set", { tokenId: CAR, account, scope, card });
    expect((await set(noKey)).error).to.equal("no_key");
    expect((await set(owner)).status).to.equal(400);
    expect((await set(driver, data(), "all")).status).to.equal(400);
    expect((await set(driver, Buffer.from('{"plate":"AB123CD"}').toString("base64"))).error).to.equal("bad_payload");
    expect((await set(driver, data(6000))).error).to.equal("bad_payload");
    await letIn(driver);
    expect((await as(driver)("pending/add", { tokenId: CAR, file: data(20000) })).error).to.equal("bad_payload");
    expect((await as(driver)("pending/photo", { tokenId: CAR, data: Buffer.from("a photo in clear, long enough to pass").toString("base64") })).error).to.equal("bad_payload");
    for (const a of [friend, stranger, buyer]) expect((await set(a)).status).to.equal(200);
    const fifth = ethers.Wallet.createRandom().address;
    await as(fifth)("keys", { record: record() });
    expect((await set(fifth)).error).to.equal("too_many_people");
    config.limits.uploadsPerDay.owner = 2; // its own uploads: two entries, not a third
    for (const want of [200, 200, 429]) expect((await as(driver)("pending/add", { tokenId: CAR, file: data() })).status).to.equal(want);
  });

  it("reads the holder from the real registry: an account, nobody for an unknown car, an error when it cannot tell", async () => {
    const [deployer] = await ethers.getSigners();
    const factory = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy(deployer.address);
    const vehicles = await (await ethers.getContractFactory("VehicleRegistry")).deploy("V", "V", deployer.address, await factory.getAddress());
    await factory.setVehicleRegistry(await vehicles.getAddress());
    const up = await (await ethers.getContractFactory("MockUniversalProfile")).deploy([deployer.address], [0x7f3f06n]);
    await up.execute(await vehicles.getAddress(), vehicles.interface.encodeFunctionData("mint", [ethers.id("v"), ethers.id("c"), "0x01"]));
    const [tokenId] = await vehicles.tokenIdsOf(await up.getAddress());
    const chain = createChain({ provider: ethers.provider, factory: await factory.getAddress(), vehicleRegistry: await vehicles.getAddress() });
    expect(await chain.holderOf(tokenId)).to.equal(await up.getAddress());
    expect(await chain.holderOf(ethers.id("nothing"))).to.equal(null);
    const wrong = createChain({ provider: ethers.provider, factory: await factory.getAddress(), vehicleRegistry: noKey });
    let failed = false;
    try { await wrong.holderOf(tokenId); } catch { failed = true; }
    expect(failed).to.equal(true);
  });
});
