// CarTrace's requests against the ChainIntegrate Account's catalog (up-onboarding, shared/catalog.js): the
// sign-in that /api/ writes, the registers' typed data, the vehicle registry's calls must be accepted by the
// extension as released; the administration must not be. The catalog comes from an up-onboarding checkout next
// to this repository (UPONBOARDING_DIR, default ../up-onboarding), at the release in UPONBOARDING_REF
// (extension-v0.6.2); without it, these tests are skipped.
const { expect } = require("chai");
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const S = require("../../api/lib/session");

const UPONBOARDING_REF = "extension-v0.6.2";
const DIR = process.env.UPONBOARDING_DIR || path.join(__dirname, "..", "..", "..", "up-onboarding");
const FILE = path.join(DIR, "shared", "catalog.js");
const ORIGIN = "https://cartrace.chainintegrate.it";
const VEHICLES = "0x7dEba0721335F97c25A48ad86bB4717B1E2c8Bd4";
const FACTORY = "0x0680Cb113E7A11513E60fA970081bEC95D33C5E7";
const REGISTER = "0x1111111111111111111111111111111111111111";
const V = "uint256 nonce,uint256 validFrom,uint256 deadline";
const TYPES = {
  RecordService: `address signer,bytes32 payloadHash,${V}`,
  ShareRecordKey: `address signer,bytes32 recordId,bytes32 wrapHash,${V}`,
  IssueVehicle: `address signer,bytes32 vehicleId,bytes32 contentHash,bytes32 recordRefHash,${V}`,
  SetOperator: `address operator,bool enabled,${V}`,
  TransferOwnership: `address newOwner,${V}`,
  CancelOwnershipTransfer: `address pendingOwner,${V}`,
  AcceptOwnership: `address newOwner,${V}`,
  CancelNonces: `address signer,uint256[] nonces,${V}`,
};

describe(`ChainIntegrate Account catalog (${UPONBOARDING_REF})`, function () {
  let C, project;
  const account = ethers.Wallet.createRandom().address;

  before(function () {
    if (!fs.existsSync(FILE)) return this.skip();
    C = require(FILE);
    project = C.projectForOrigin(ORIGIN);
  });

  it("knows CarTrace's site", () => {
    expect(project && project.id).to.equal("cartrace");
  });

  it("accepts the sign-in message /api/ writes, 7 days exactly", () => {
    const { message } = S.challenge({ key: "k".repeat(40), domain: "cartrace.chainintegrate.it", origin: ORIGIN, chainId: 42, address: account });
    const r = C.message(project, message, { origin: ORIGIN, account, chainId: 42 });
    expect(r.ok, JSON.stringify(r)).to.equal(true);
    expect(r.kind).to.equal("signIn");
    expect(r.digest).to.equal(ethers.hashMessage(message));
    expect(C.message(project, message, { origin: ORIGIN, account: ethers.Wallet.createRandom().address, chainId: 42 }).ok).to.not.equal(true);
  });

  it("accepts the registers' typed data with the contract's exact types", () => {
    const now = Math.floor(Date.now() / 1000);
    const values = {
      signer: account, payloadHash: ethers.id("p"), recordId: ethers.id("r"), wrapHash: ethers.id("w"), vehicleId: ethers.id("v"),
      contentHash: ethers.id("c"), recordRefHash: ethers.id("rr"), operator: ethers.Wallet.createRandom().address, enabled: true,
      newOwner: account, pendingOwner: ethers.Wallet.createRandom().address, nonces: ["1", "2"],
    };
    for (const [name, fields] of Object.entries(TYPES)) {
      const list = fields.split(",").map((f) => { const [type, n] = f.split(" "); return { name: n, type }; });
      const message = Object.fromEntries(list.map((f) => [f.name, f.name === "nonce" ? "7" : f.name === "validFrom" ? String(now - 60) : f.name === "deadline" ? String(now + 3600) : values[f.name]]));
      const typed = { domain: { name: "MyCarBookServiceRegistry", version: "1", chainId: 42, verifyingContract: REGISTER }, types: { [name]: list }, primaryType: name, message };
      const r = C.typedData(project, typed, { account, chainId: 42 });
      expect(r.ok, `${name}: ${JSON.stringify(r)}`).to.equal(true);
      expect(r.signer).to.equal("admin");
      expect(r.needs[0]).to.include({ factory: FACTORY, check: "isRegistry(address)" });
    }
  });

  it("accepts the owners' calls to the vehicle registry, refuses offering a car to oneself", () => {
    const i = new ethers.Interface([
      "function mint(bytes32,bytes32,bytes)", "function updateRecord(bytes32,bytes32,bytes)", "function logEntry(bytes32,bytes32,bytes32,bytes)",
      "function offerTransfer(bytes32,address)", "function cancelTransferOffer(bytes32)", "function acceptTransfer(bytes32)",
    ]);
    const t = ethers.id("token");
    const calls = {
      mint: [ethers.id("v"), ethers.id("c"), "0x1234"], updateRecord: [t, ethers.id("c"), "0x1234"], logEntry: [t, ethers.id("km"), ethers.id("c"), "0x1234"],
      offerTransfer: [t, ethers.Wallet.createRandom().address], cancelTransferOffer: [t], acceptTransfer: [t],
    };
    for (const [fn, args] of Object.entries(calls)) {
      const r = C.call({ chainId: 42, to: VEHICLES, data: i.encodeFunctionData(fn, args), account }, project);
      expect(r.ok, `${fn}: ${JSON.stringify(r)}`).to.equal(true);
    }
    expect(C.call({ chainId: 42, to: VEHICLES, data: i.encodeFunctionData("offerTransfer", [t, account]), account }, project).ok).to.not.equal(true);
  });

  it("refuses ChainIntegrate's administration", () => {
    const v = new ethers.Interface(["function setArbiter(address)", "function setFactory(address,bool)", "function setVerifiedToken(bytes32,bytes32)"]);
    const f = new ethers.Interface(["function setActiveUntil(address,uint64)", "function createRegistry(bytes32,address,uint8,string,string,uint64)"]);
    const refused = [
      { to: VEHICLES, data: v.encodeFunctionData("setArbiter", [account]) },
      { to: VEHICLES, data: v.encodeFunctionData("setFactory", [account, true]) },
      { to: VEHICLES, data: v.encodeFunctionData("setVerifiedToken", [ethers.id("t"), ethers.id("r")]) },
      { to: FACTORY, data: f.encodeFunctionData("setActiveUntil", [REGISTER, 1n]) },
      { to: FACTORY, data: f.encodeFunctionData("createRegistry", [ethers.id("s"), account, 1, "x", "XXX", 1n]) },
    ];
    for (const r of refused) expect(C.call({ chainId: 42, ...r, account }, project).ok).to.not.equal(true);
  });
});
