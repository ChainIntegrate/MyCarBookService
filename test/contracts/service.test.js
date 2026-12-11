// MyCarBook Service contracts (docs/DESIGN.md §6, §11). Each requirement has a test that tries to get round
// it and checks it is refused.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const ROLE = { WORKSHOP: 1, BODY_SHOP: 2, DEALER: 4, MANUFACTURER: 5 };
const STATUS = { None: 0, Active: 1, Superseded: 2, Conflict: 3 };
const ADMIN_PERMS = 0x7f3f06n; // up-onboarding's administrator key
const ACCESS_PERMS = 0x800n | 0x40000n | 0x200000n | 0x400000n; // up-onboarding's access key (SIGN, no EDITPERMISSIONS)
const DAY = 24 * 3600;
const YEAR = 365 * DAY;

const id = (s) => ethers.id(s);
const ref = (s) => ethers.toUtf8Bytes(`ipfs://Qm${s}`);
const commit = (km, salt) => ethers.solidityPackedKeccak256(["uint256", "bytes32"], [km, salt]);

const V = [
  { name: "nonce", type: "uint256" },
  { name: "validFrom", type: "uint256" },
  { name: "deadline", type: "uint256" },
];
const TYPES = {
  RecordService: [{ name: "signer", type: "address" }, { name: "payloadHash", type: "bytes32" }, ...V],
  ShareRecordKey: [{ name: "signer", type: "address" }, { name: "recordId", type: "bytes32" }, { name: "wrapHash", type: "bytes32" }, ...V],
  IssueVehicle: [
    { name: "signer", type: "address" },
    { name: "vehicleId", type: "bytes32" },
    { name: "contentHash", type: "bytes32" },
    { name: "recordRefHash", type: "bytes32" },
    ...V,
  ],
  SetOperator: [{ name: "operator", type: "address" }, { name: "enabled", type: "bool" }, ...V],
  SetData: [{ name: "dataKeys", type: "bytes32[]" }, { name: "dataValuesHash", type: "bytes32" }, ...V],
  TransferOwnership: [{ name: "newOwner", type: "address" }, ...V],
  CancelOwnershipTransfer: [{ name: "pendingOwner", type: "address" }, ...V],
  AcceptOwnership: [{ name: "newOwner", type: "address" }, ...V],
  CancelNonces: [{ name: "signer", type: "address" }, { name: "nonces", type: "uint256[]" }, ...V],
};

let nonceCounter = 1n;

/** A validity as the apps make it: from a minute ago, for `seconds`. */
async function validity(seconds = 3600, over = {}) {
  const now = BigInt(await time.latest());
  return { nonce: nonceCounter++, validFrom: now - 60n, deadline: now + BigInt(seconds), ...over };
}

async function sign(wallet, registry, typeName, value) {
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "MyCarBookServiceRegistry", version: "1", chainId, verifyingContract: await registry.getAddress() };
  return wallet.signTypedData(domain, { [typeName]: TYPES[typeName] }, value);
}

async function fixture() {
  const [deployer, arbiter, stranger, privateA, privateB, buyer, relayer] = await ethers.getSigners();
  const adminKey = ethers.Wallet.createRandom();
  const accessKey = ethers.Wallet.createRandom();
  const staff = ethers.Wallet.createRandom();
  const workshopOwner = ethers.Wallet.createRandom().connect(ethers.provider);
  await relayer.sendTransaction({ to: workshopOwner.address, value: ethers.parseEther("1") });

  const factory = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy(deployer.address);
  const vehicles = await (await ethers.getContractFactory("VehicleRegistry")).deploy("MyCarBook Vehicles", "MCBV", deployer.address, await factory.getAddress());
  await factory.setVehicleRegistry(await vehicles.getAddress());
  await vehicles.setArbiter(arbiter.address);
  const until = BigInt(await time.latest()) + BigInt(YEAR);

  // The dealer's account: a Universal Profile with an administrator key and an access key.
  const dealerUp = await (await ethers.getContractFactory("MockUniversalProfile")).deploy([adminKey.address, accessKey.address], [ADMIN_PERMS, ACCESS_PERMS]);
  const dealerAddr = await factory.predictRegistryAddress(id("dealer"));
  await factory.createRegistry(id("dealer"), await dealerUp.getAddress(), ROLE.DEALER, "Rossi Auto", "RSS", until);
  const dealer = await ethers.getContractAt("ServiceRegistry", dealerAddr);

  const workshopAddr = await factory.predictRegistryAddress(id("workshop"));
  await factory.createRegistry(id("workshop"), workshopOwner.address, ROLE.WORKSHOP, "Officina Bianchi", "OFB", until);
  const workshop = await ethers.getContractAt("ServiceRegistry", workshopAddr);

  // The workshop authorizes a staff phone (owner = an EOA key; the relayer sends).
  const v = await validity();
  const sig = await sign(workshopOwner, workshop, "SetOperator", { operator: staff.address, enabled: true, ...v });
  await workshop.connect(relayer).setOperatorSigned(staff.address, true, v, sig);

  return { deployer, arbiter, stranger, privateA, privateB, buyer, relayer, adminKey, accessKey, staff, workshopOwner, factory, vehicles, dealerUp, dealer, workshop, until };
}

async function payload(over = {}) {
  return {
    recordId: id(`record-${Math.random()}`),
    vehicleId: id("VIN-1"),
    serviceDate: BigInt(await time.latest()) - BigInt(DAY),
    kmCommitment: commit(120000, id("salt")),
    contentHash: id("content"),
    contentRef: ref("content"),
    corrects: ethers.ZeroHash,
    ...over,
  };
}

/** A record signed by `wallet` for `signer` (default: the wallet itself), sent by `sender`. */
async function record(registry, sender, wallet, p, opts = {}) {
  const v = opts.validity || (await validity());
  const signer = opts.signer || wallet.address;
  const sig = await sign(wallet, registry, "RecordService", { signer, payloadHash: await registry.hashPayload(p), ...v });
  return { send: () => registry.connect(sender).recordService(p, signer, v, sig), v };
}

describe("ServiceRegistryFactory", () => {
  it("only ChainIntegrate creates registers; owner, role and a future end date required", async () => {
    const { factory, stranger, until } = await loadFixture(fixture);
    await expect(factory.connect(stranger).createRegistry(id("x"), stranger.address, ROLE.WORKSHOP, "X", "X", until)).to.be.revertedWith("Ownable: caller is not the owner");
    await expect(factory.createRegistry(id("y"), ethers.ZeroAddress, ROLE.WORKSHOP, "Y", "Y", until)).to.be.revertedWithCustomError(factory, "InvalidOwner");
    await expect(factory.createRegistry(id("z"), stranger.address, 0, "Z", "Z", until)).to.be.revertedWithCustomError(factory, "InvalidRole");
    await expect(factory.createRegistry(id("w"), stranger.address, 99, "W", "W", until)).to.be.revertedWithCustomError(factory, "InvalidRole");
    const past = BigInt(await time.latest());
    await expect(factory.createRegistry(id("p"), stranger.address, ROLE.WORKSHOP, "P", "P", past)).to.be.revertedWithCustomError(factory, "InvalidActiveUntil");
  });

  it("the authorization ends by itself at its date; ChainIntegrate renews or ends it, nobody else", async () => {
    const { factory, workshop, stranger, until } = await loadFixture(fixture);
    const w = await workshop.getAddress();
    expect(await factory.isActive(w)).to.equal(true);
    await time.increaseTo(until);
    expect(await factory.isActive(w)).to.equal(false);
    await expect(factory.connect(stranger).setActiveUntil(w, until + BigInt(YEAR))).to.be.revertedWith("Ownable: caller is not the owner");
    await expect(factory.setActiveUntil(stranger.address, until)).to.be.revertedWithCustomError(factory, "UnknownRegistry");
    await expect(factory.setActiveUntil(w, until + BigInt(YEAR))).to.emit(factory, "ActiveUntilSet");
    expect(await factory.isActive(w)).to.equal(true);
    await factory.setActiveUntil(w, BigInt(await time.latest())); // ended now
    expect(await factory.isActive(w)).to.equal(false);
  });

  it("vehicle registry set once; renounce disabled; registers listed; versions", async () => {
    const { factory, vehicles, dealer, workshop } = await loadFixture(fixture);
    await expect(factory.setVehicleRegistry(await vehicles.getAddress())).to.be.revertedWithCustomError(factory, "VehicleRegistryAlreadySet");
    await expect(factory.renounceOwnership()).to.be.revertedWithCustomError(factory, "RenounceDisabled");
    expect(await factory.registries(0, 10)).to.deep.equal([await dealer.getAddress(), await workshop.getAddress()]);
    expect(await factory.roleOf(await dealer.getAddress())).to.equal(ROLE.DEALER);
    expect(await factory.VERSION()).to.equal(1n);
    expect(await workshop.VERSION()).to.equal(1n);
    expect(await vehicles.VERSION()).to.equal(1n);
  });

  it("a register cannot be initialized twice, nor the implementation", async () => {
    const { factory, workshop, stranger } = await loadFixture(fixture);
    await expect(workshop.initialize("A", "A", stranger.address, ROLE.DEALER)).to.be.revertedWith("Initializable: contract is already initialized");
    const impl = await ethers.getContractAt("ServiceRegistry", await factory.implementation());
    await expect(impl.initialize("A", "A", stranger.address, ROLE.DEALER)).to.be.revertedWith("Initializable: contract is already initialized");
  });
});

describe("ServiceRegistry — records", () => {
  it("a staff key records a service; the record is minted to the business and holds only what the chain may know", async () => {
    const { workshop, staff, workshopOwner, relayer } = await loadFixture(fixture);
    const p = await payload();
    const r = await record(workshop, relayer, staff, p);
    await expect(r.send()).to.emit(workshop, "ServiceRecorded").withArgs(p.recordId, p.vehicleId, staff.address, p.serviceDate, p.kmCommitment, p.contentHash, p.corrects, ethers.hexlify(p.contentRef));
    expect(await workshop.tokenOwnerOf(p.recordId)).to.equal(workshopOwner.address);
    const rec = await workshop.recordOf(p.recordId);
    expect(rec.signer).to.equal(staff.address);
    expect(rec.kmCommitment).to.equal(p.kmCommitment);
  });

  it("refused: a key that is not owner or operator; a signature by another key", async () => {
    const { workshop, staff, relayer } = await loadFixture(fixture);
    const outsider = ethers.Wallet.createRandom();
    await expect((await record(workshop, relayer, outsider, await payload())).send()).to.be.revertedWithCustomError(workshop, "NotAuthorized");
    const forged = await record(workshop, relayer, ethers.Wallet.createRandom(), await payload(), { signer: staff.address });
    await expect(forged.send()).to.be.revertedWithCustomError(workshop, "InvalidSignature");
  });

  it("refused: payload changed after signing; replay", async () => {
    const { workshop, staff, relayer } = await loadFixture(fixture);
    const p = await payload();
    const v = await validity();
    const sig = await sign(staff, workshop, "RecordService", { signer: staff.address, payloadHash: await workshop.hashPayload(p), ...v });
    const tampered = { ...p, kmCommitment: commit(20000, id("salt")) };
    await expect(workshop.connect(relayer).recordService(tampered, staff.address, v, sig)).to.be.revertedWithCustomError(workshop, "InvalidSignature");
    const r = await record(workshop, relayer, staff, await payload());
    await r.send();
    await expect(r.send()).to.be.revertedWithCustomError(workshop, "NonceAlreadyUsed");
  });

  it("validity (G-07): expired, starting more than an hour ahead, or longer than 7 days, refused", async () => {
    const { workshop, staff, relayer } = await loadFixture(fixture);
    const now = BigInt(await time.latest());
    const cases = [
      [{ validFrom: now - 3600n, deadline: now - 1n }, "SignatureExpired"],
      [{ validFrom: now + 7200n, deadline: now + 9000n }, "SignatureNotYetValid"],
      [{ validFrom: now - 60n, deadline: now - 60n + BigInt(7 * DAY) + 1n }, "ValidityTooLong"],
    ];
    for (const [over, error] of cases) {
      const r = await record(workshop, relayer, staff, await payload(), { validity: await validity(3600, over) });
      await expect(r.send()).to.be.revertedWithCustomError(workshop, error);
    }
  });

  it("refused: empty vehicleId, commitment, content, reference, id or date; a date far in the future", async () => {
    const { workshop, staff, relayer } = await loadFixture(fixture);
    for (const over of [{ vehicleId: ethers.ZeroHash }, { kmCommitment: ethers.ZeroHash }, { contentHash: ethers.ZeroHash }, { contentRef: "0x" }, { recordId: ethers.ZeroHash }, { serviceDate: 0n }]) {
      await expect((await record(workshop, relayer, staff, await payload(over))).send()).to.be.revertedWithCustomError(workshop, "InvalidRecord");
    }
    const future = await record(workshop, relayer, staff, await payload({ serviceDate: BigInt(await time.latest()) + BigInt(3 * DAY) }));
    await expect(future.send()).to.be.revertedWithCustomError(workshop, "ServiceDateInFuture");
  });

  it("corrections (A06): only the owner, only of an existing record; a record id cannot be reused", async () => {
    const { workshop, staff, workshopOwner, relayer } = await loadFixture(fixture);
    const first = await payload();
    await (await record(workshop, relayer, staff, first)).send();
    await expect((await record(workshop, relayer, staff, await payload({ corrects: first.recordId }))).send()).to.be.revertedWithCustomError(workshop, "CorrectionsByOwnerOnly");
    await expect((await record(workshop, relayer, workshopOwner, await payload({ corrects: id("nope") }))).send()).to.be.revertedWithCustomError(workshop, "UnknownRecord");
    await expect((await record(workshop, relayer, workshopOwner, await payload({ corrects: first.recordId }))).send()).to.emit(workshop, "ServiceRecorded");
    await expect((await record(workshop, relayer, staff, await payload({ recordId: first.recordId }))).send()).to.be.revertedWithCustomError(workshop, "RecordAlreadyExists");
  });

  it("an ended authorization (§11.4): no new record, even sent by the business itself; renewed, it records again", async () => {
    const { factory, workshop, staff, workshopOwner, relayer, until } = await loadFixture(fixture);
    await time.increaseTo(until);
    await expect((await record(workshop, relayer, staff, await payload())).send()).to.be.revertedWithCustomError(workshop, "RegistryNotActive");
    // sent by the owner's own key, paying its gas: still refused
    await expect((await record(workshop, workshopOwner, workshopOwner, await payload())).send()).to.be.revertedWithCustomError(workshop, "RegistryNotActive");
    await factory.setActiveUntil(await workshop.getAddress(), until + BigInt(YEAR));
    await expect((await record(workshop, relayer, staff, await payload())).send()).to.emit(workshop, "ServiceRecorded");
  });

  it("records are not transferable, not even by the owner", async () => {
    const { workshop, staff, relayer, workshopOwner, stranger } = await loadFixture(fixture);
    const p = await payload();
    await (await record(workshop, relayer, staff, p)).send();
    await expect(workshop.connect(workshopOwner).transfer(workshopOwner.address, stranger.address, p.recordId, true, "0x")).to.be.revertedWithCustomError(workshop, "TransfersDisabled");
  });

  it("record key handed over by an authorized key only, for an existing record, also after the authorization ended", async () => {
    const { workshop, staff, relayer, until } = await loadFixture(fixture);
    const p = await payload();
    await (await record(workshop, relayer, staff, p)).send();
    const wrap = ethers.toUtf8Bytes("wrapped-key");
    const share = async (wallet, recordId) => {
      const v = await validity();
      const sig = await sign(wallet, workshop, "ShareRecordKey", { signer: wallet.address, recordId, wrapHash: ethers.keccak256(wrap), ...v });
      return workshop.connect(relayer).shareRecordKey(recordId, wrap, wallet.address, v, sig);
    };
    await expect(share(ethers.Wallet.createRandom(), p.recordId)).to.be.revertedWithCustomError(workshop, "NotAuthorized");
    await expect(share(staff, id("unknown"))).to.be.revertedWithCustomError(workshop, "UnknownRecord");
    await time.increaseTo(until);
    await expect(share(staff, p.recordId)).to.emit(workshop, "RecordKeyShared");
  });

  it("cancelling unsent signatures: by the signer itself, or by the owner for anyone; nobody else", async () => {
    const { workshop, staff, workshopOwner, relayer } = await loadFixture(fixture);
    const pending = await record(workshop, relayer, staff, await payload());
    const cancel = async (wallet, signer, by) => {
      const v = await validity();
      const sig = await sign(wallet, workshop, "CancelNonces", { signer, nonces: [pending.v.nonce], ...v });
      return workshop.connect(relayer).cancelNoncesSigned(signer, [pending.v.nonce], by, v, sig);
    };
    const outsider = ethers.Wallet.createRandom();
    await expect(cancel(outsider, staff.address, outsider.address)).to.be.revertedWithCustomError(workshop, "NotAuthorized");
    await expect(cancel(workshopOwner, staff.address, workshopOwner.address)).to.emit(workshop, "NoncesCancelled");
    await expect(pending.send()).to.be.revertedWithCustomError(workshop, "NonceAlreadyUsed");
    const own = await record(workshop, relayer, staff, await payload());
    await expect(cancel(staff, staff.address, staff.address)).to.emit(workshop, "NoncesCancelled"); // the staff's earlier nonce: already used, idempotent
    expect(await workshop.isNonceUsed(staff.address, own.v.nonce)).to.equal(false);
  });
});

describe("ServiceRegistry — the owner's operations (A01)", () => {
  it("a Universal Profile owner: an administrator key may add an operator, an access key (SIGN only) may not", async () => {
    const { dealer, adminKey, accessKey, relayer } = await loadFixture(fixture);
    const newStaff = ethers.Wallet.createRandom();
    const op = async (wallet) => {
      const v = await validity();
      const sig = await sign(wallet, dealer, "SetOperator", { operator: newStaff.address, enabled: true, ...v });
      return dealer.connect(relayer).setOperatorSigned(newStaff.address, true, v, sig);
    };
    await expect(op(accessKey)).to.be.revertedWithCustomError(dealer, "NotAdministrator");
    await expect(op(ethers.Wallet.createRandom())).to.be.revertedWithCustomError(dealer, "InvalidSignature");
    await expect(op(adminKey)).to.emit(dealer, "OperatorChanged").withArgs(newStaff.address, true);
  });

  it("the owner's own records need an administrator key too; an access key is refused", async () => {
    const { dealer, dealerUp, adminKey, accessKey, relayer } = await loadFixture(fixture);
    const up = await dealerUp.getAddress();
    await expect((await record(dealer, relayer, accessKey, await payload(), { signer: up })).send()).to.be.revertedWithCustomError(dealer, "NotAdministrator");
    await expect((await record(dealer, relayer, adminKey, await payload(), { signer: up })).send()).to.emit(dealer, "ServiceRecorded");
  });

  it("direct owner paths are closed: every change goes through a signed operation", async () => {
    const { workshop, workshopOwner, stranger } = await loadFixture(fixture);
    const w = workshop.connect(workshopOwner);
    await expect(w.setData(id("k"), "0x01")).to.be.revertedWithCustomError(workshop, "UseSignedOperation");
    await expect(w.setDataBatch([id("k")], ["0x01"])).to.be.revertedWithCustomError(workshop, "UseSignedOperation");
    await expect(w.setDataForTokenId(id("t"), id("k"), "0x01")).to.be.revertedWithCustomError(workshop, "UseSignedOperation");
    await expect(w.setDataBatchForTokenIds([id("t")], [id("k")], ["0x01"])).to.be.revertedWithCustomError(workshop, "UseSignedOperation");
    await expect(w.transferOwnership(stranger.address)).to.be.revertedWithCustomError(workshop, "UseSignedOperation");
    await expect(w.renounceOwnership()).to.be.revertedWithCustomError(workshop, "RenounceDisabled");
  });

  it("setData only with an administrator signature; LSP4 name stays read-only", async () => {
    const { dealer, adminKey, accessKey, relayer } = await loadFixture(fixture);
    const go = async (wallet, keys, values) => {
      const v = await validity();
      const dataValuesHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes[]"], [values]));
      const sig = await sign(wallet, dealer, "SetData", { dataKeys: keys, dataValuesHash, ...v });
      return dealer.connect(relayer).setDataSigned(keys, values, v, sig);
    };
    const k = [id("MCBKeyWrap:0")];
    const val = [ethers.toUtf8Bytes("wrap")];
    await expect(go(accessKey, k, val)).to.be.revertedWithCustomError(dealer, "NotAdministrator");
    await go(adminKey, k, val);
    expect(await dealer.getData(k[0])).to.equal(ethers.hexlify(val[0]));
    const LSP4_NAME = "0xdeba1e292f8ba88238e10ab3c7f88bd4be4fac56cad5194b6ecceaf653468af1";
    await expect(go(adminKey, [LSP4_NAME], [ethers.toUtf8Bytes("Other")])).to.be.reverted;
  });

  it("handover: accepted only after 3 days, cancellable meanwhile; records follow with syncHolders", async () => {
    const { workshop, workshopOwner, staff, relayer, privateA } = await loadFixture(fixture);
    const p = await payload();
    await (await record(workshop, relayer, staff, p)).send();
    const newOwner = ethers.Wallet.createRandom();
    const start = async (wallet) => {
      const v = await validity();
      const sig = await sign(wallet, workshop, "TransferOwnership", { newOwner: newOwner.address, ...v });
      return workshop.connect(relayer).transferOwnershipSigned(newOwner.address, v, sig);
    };
    const accept = async () => {
      const v = await validity();
      const sig = await sign(newOwner, workshop, "AcceptOwnership", { newOwner: newOwner.address, ...v });
      return workshop.connect(relayer).acceptOwnershipSigned(v, sig);
    };
    await expect(start(staff)).to.be.revertedWithCustomError(workshop, "InvalidSignature");
    await expect(start(workshopOwner)).to.emit(workshop, "OwnershipTransferStarted");
    await expect(accept()).to.be.revertedWithCustomError(workshop, "OwnershipTransferNotReady");
    // cancelled by the owner
    const v = await validity();
    const sig = await sign(workshopOwner, workshop, "CancelOwnershipTransfer", { pendingOwner: newOwner.address, ...v });
    await expect(workshop.connect(relayer).cancelOwnershipTransferSigned(newOwner.address, v, sig)).to.emit(workshop, "OwnershipTransferCancelled");
    await time.increase(3 * DAY + 1);
    await expect(accept()).to.be.revertedWithCustomError(workshop, "NoOwnershipTransfer");
    // started again, accepted after 3 days
    await start(workshopOwner);
    await time.increase(3 * DAY + 1);
    await accept();
    expect(await workshop.owner()).to.equal(newOwner.address);
    await workshop.connect(privateA).syncHolders([p.recordId]);
    expect(await workshop.tokenOwnerOf(p.recordId)).to.equal(newOwner.address);
  });
});

describe("VehicleRegistry", () => {
  async function issue(dealer, wallet, signer, relayer, vehicleId = id("VIN-1")) {
    const v = await validity();
    const recordRef = ref("vehicle-verified");
    const sig = await sign(wallet, dealer, "IssueVehicle", { signer, vehicleId, contentHash: id("record-v"), recordRefHash: ethers.keccak256(recordRef), ...v });
    return dealer.connect(relayer).issueVehicle(vehicleId, id("record-v"), recordRef, signer, v, sig);
  }
  const lastVehicleToken = async (vehicles) => (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).at(-1).args.tokenId;

  it("open: anyone mints for themselves; two private tokens on the same vehicleId are both active", async () => {
    const { vehicles, privateA, privateB } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    await vehicles.connect(privateB).mint(id("VIN-1"), id("r"), ref("b"));
    const [a, b] = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).map((l) => l.args.tokenId);
    expect(await vehicles.tokenOwnerOf(a)).to.equal(privateA.address);
    expect(await vehicles.statusOf(a)).to.equal(STATUS.Active);
    expect(await vehicles.statusOf(b)).to.equal(STATUS.Active);
    await expect(vehicles.connect(privateA).mint(ethers.ZeroHash, id("r"), ref("a"))).to.be.revertedWithCustomError(vehicles, "InvalidVehicle");
  });

  it("a dealer's verified token supersedes the private ones, in one step and without loops", async () => {
    const { vehicles, privateA, privateB, dealer, adminKey, dealerUp, relayer } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    await vehicles.connect(privateB).mint(id("VIN-1"), id("r"), ref("b"));
    const [a, b] = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).map((l) => l.args.tokenId);
    await expect(issue(dealer, adminKey, await dealerUp.getAddress(), relayer)).to.emit(dealer, "VehicleIssued");
    const v = await lastVehicleToken(vehicles);
    expect(await vehicles.tokenOwnerOf(v)).to.equal(await dealerUp.getAddress());
    expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(v);
    expect(await vehicles.statusOf(v)).to.equal(STATUS.Active);
    expect(await vehicles.statusOf(a)).to.equal(STATUS.Superseded);
    expect(await vehicles.statusOf(b)).to.equal(STATUS.Superseded);
  });

  it("refused: a private mint on a vehicleId that already has a verified token", async () => {
    const { vehicles, privateA, dealer, adminKey, dealerUp, relayer } = await loadFixture(fixture);
    await issue(dealer, adminKey, await dealerUp.getAddress(), relayer);
    await expect(vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"))).to.be.revertedWithCustomError(vehicles, "VehicleAlreadyVerified");
  });

  it("refused: issuance by anyone but an active dealer or manufacturer register, or by the dealer's access key", async () => {
    const { vehicles, factory, workshop, staff, relayer, privateA, dealer, adminKey, accessKey, dealerUp } = await loadFixture(fixture);
    const up = await dealerUp.getAddress();
    await expect(vehicles.connect(privateA).issueVerified(id("VIN-9"), id("r"), ref("x"))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
    await expect(issue(workshop, staff, staff.address, relayer, id("VIN-9"))).to.be.revertedWithCustomError(vehicles, "RoleCannotIssue");
    await expect(issue(dealer, accessKey, up, relayer, id("VIN-9"))).to.be.revertedWithCustomError(dealer, "NotAdministrator");
    await factory.setActiveUntil(await dealer.getAddress(), BigInt(await time.latest()));
    await expect(issue(dealer, adminKey, up, relayer, id("VIN-9"))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
  });

  it("factories: ChainIntegrate adds a new version, its registers issue and the vehicles stay; one taken off issues no more", async () => {
    const { vehicles, factory, dealer, adminKey, dealerUp, relayer, stranger, until } = await loadFixture(fixture);
    const up = await dealerUp.getAddress();
    await issue(dealer, adminKey, up, relayer);
    const first = await lastVehicleToken(vehicles);
    expect(await vehicles.isFactory(await factory.getAddress())).to.equal(true);

    // Version 2 of the registers: a new factory, linked to the same vehicle registry.
    const factory2 = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy((await ethers.getSigners())[0].address);
    await factory2.setVehicleRegistry(await vehicles.getAddress());
    const dealer2Addr = await factory2.predictRegistryAddress(id("dealer-v2"));
    await factory2.createRegistry(id("dealer-v2"), up, ROLE.DEALER, "Rossi Auto", "RSS", until);
    const dealer2 = await ethers.getContractAt("ServiceRegistry", dealer2Addr);
    // Not on the list yet: refused.
    await expect(issue(dealer2, adminKey, up, relayer, id("VIN-2"))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
    // Only the owner keeps the list; no key, no repeat.
    await expect(vehicles.connect(stranger).setFactory(await factory2.getAddress(), true)).to.be.reverted;
    await expect(vehicles.setFactory(stranger.address, true)).to.be.revertedWithCustomError(vehicles, "InvalidFactory");
    await expect(vehicles.setFactory(await factory.getAddress(), true)).to.be.revertedWithCustomError(vehicles, "InvalidFactory");
    await expect(vehicles.setFactory(await factory2.getAddress(), true)).to.emit(vehicles, "FactorySet");
    await issue(dealer2, adminKey, up, relayer, id("VIN-2"));
    const second = await lastVehicleToken(vehicles);
    expect((await vehicles.vehicleOf(second)).issuer).to.equal(dealer2Addr);
    expect(await vehicles.statusOf(second)).to.equal(STATUS.Active);

    // The first factory taken off: its registers issue no more; what they issued stays verified.
    await vehicles.setFactory(await factory.getAddress(), false);
    await expect(issue(dealer, adminKey, up, relayer, id("VIN-3"))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
    expect(await vehicles.statusOf(first)).to.equal(STATUS.Active);
    expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(first);
  });

  it("refused: a contract that claims a listed factory but is not one of its registers", async () => {
    const { vehicles, factory } = await loadFixture(fixture);
    const fake = await (await ethers.getContractFactory("FakeRegister")).deploy(await factory.getAddress(), await vehicles.getAddress());
    await expect(fake.issue(id("VIN-9"), id("r"), ref("x"))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
    const holder = await (await ethers.getContractFactory("ReentrantHolder")).deploy(); // no factory()
    await expect(holder.call(await vehicles.getAddress(), vehicles.interface.encodeFunctionData("issueVerified", [id("VIN-9"), id("r"), ref("x")]))).to.be.revertedWithCustomError(vehicles, "NotAnActiveIssuer");
  });

  it("a second verified token is minted in conflict; the arbiter resolves", async () => {
    const { vehicles, factory, dealer, adminKey, dealerUp, relayer, arbiter, stranger, until } = await loadFixture(fixture);
    await issue(dealer, adminKey, await dealerUp.getAddress(), relayer);
    const first = await lastVehicleToken(vehicles);
    const maker = ethers.Wallet.createRandom();
    const makerAddr = await factory.predictRegistryAddress(id("maker"));
    await factory.createRegistry(id("maker"), maker.address, ROLE.MANUFACTURER, "Maker", "MKR", until);
    const makerReg = await ethers.getContractAt("ServiceRegistry", makerAddr);
    await issue(makerReg, maker, maker.address, relayer);
    const second = await lastVehicleToken(vehicles);
    expect(await vehicles.statusOf(second)).to.equal(STATUS.Conflict);
    expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(first);

    await expect(vehicles.connect(stranger).setVerifiedToken(second, id("reason"))).to.be.revertedWithCustomError(vehicles, "NotArbiter");
    await vehicles.connect(arbiter).setVerifiedToken(second, id("reason"));
    await vehicles.connect(arbiter).arbitrate(first, STATUS.Superseded, id("reason"));
    expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(second);
    expect(await vehicles.statusOf(second)).to.equal(STATUS.Active);
    expect(await vehicles.statusOf(first)).to.equal(STATUS.Superseded);
    await expect(vehicles.connect(arbiter).arbitrate(first, STATUS.Conflict, id("r"))).to.be.revertedWithCustomError(vehicles, "InvalidStatus");
  });

  it("the arbiter can supersede or restore a private token; nobody else can", async () => {
    const { vehicles, privateA, privateB, arbiter } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    const a = await lastVehicleToken(vehicles);
    await expect(vehicles.connect(privateB).arbitrate(a, STATUS.Superseded, id("r"))).to.be.revertedWithCustomError(vehicles, "NotArbiter");
    await expect(vehicles.connect(arbiter).arbitrate(a, STATUS.Superseded, id("r"))).to.emit(vehicles, "StatusArbitrated");
    expect(await vehicles.statusOf(a)).to.equal(STATUS.Superseded);
    await vehicles.connect(arbiter).arbitrate(a, STATUS.None, id("r"));
    expect(await vehicles.statusOf(a)).to.equal(STATUS.Active);
    await expect(vehicles.connect(arbiter).setVerifiedToken(a, id("r"))).to.be.revertedWithCustomError(vehicles, "NotVerifiedToken");
  });

  it("only the holder updates the record and logs entries", async () => {
    const { vehicles, privateA, privateB } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    const a = await lastVehicleToken(vehicles);
    await expect(vehicles.connect(privateB).updateRecord(a, id("r2"), ref("a2"))).to.be.revertedWithCustomError(vehicles, "NotHolder");
    await expect(vehicles.connect(privateB).logEntry(a, commit(1, id("s")), id("c"), ref("e"))).to.be.revertedWithCustomError(vehicles, "NotHolder");
    await expect(vehicles.connect(privateA).logEntry(a, ethers.ZeroHash, id("c"), ref("e"))).to.be.revertedWithCustomError(vehicles, "InvalidVehicle");
    await expect(vehicles.connect(privateA).logEntry(a, commit(1, id("s")), id("c"), ref("e"))).to.emit(vehicles, "EntryLogged");
    await expect(vehicles.connect(privateA).updateRecord(a, id("r2"), ref("a2"))).to.emit(vehicles, "VehicleRecordUpdated");
  });

  it("the contract owner cannot change any vehicle's data (V2 MCB-04), nor renounce", async () => {
    const { vehicles, privateA, deployer } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    const a = await lastVehicleToken(vehicles);
    const KEY = await vehicles.VEHICLE_RECORD_KEY();
    await expect(vehicles.connect(deployer).setDataForTokenId(a, KEY, ref("forged"))).to.be.revertedWithCustomError(vehicles, "OwnerCannotEditVehicles");
    await expect(vehicles.connect(deployer).setDataBatchForTokenIds([a], [KEY], [ref("forged")])).to.be.revertedWithCustomError(vehicles, "OwnerCannotEditVehicles");
    await expect(vehicles.connect(deployer).renounceOwnership()).to.be.revertedWithCustomError(vehicles, "RenounceDisabled");
  });

  it("transfers: no push (direct transfer or operator refused), only offer + accept by the recipient", async () => {
    const { vehicles, privateA, buyer, stranger } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    const a = await lastVehicleToken(vehicles);
    await expect(vehicles.connect(privateA).transfer(privateA.address, buyer.address, a, true, "0x")).to.be.revertedWithCustomError(vehicles, "TransfersOnlyByOffer");
    await vehicles.connect(privateA).authorizeOperator(stranger.address, a, "0x");
    await expect(vehicles.connect(stranger).transfer(privateA.address, stranger.address, a, true, "0x")).to.be.revertedWithCustomError(vehicles, "TransfersOnlyByOffer");
    await expect(vehicles.connect(stranger).offerTransfer(a, stranger.address)).to.be.revertedWithCustomError(vehicles, "NotHolder");
    await vehicles.connect(privateA).offerTransfer(a, buyer.address);
    await expect(vehicles.connect(stranger).acceptTransfer(a)).to.be.revertedWithCustomError(vehicles, "NotOfferedTo");
    await vehicles.connect(buyer).acceptTransfer(a);
    expect(await vehicles.tokenOwnerOf(a)).to.equal(buyer.address);
    expect(await vehicles.pendingTransferOf(a)).to.equal(ethers.ZeroAddress);
    await expect(vehicles.connect(buyer).acceptTransfer(a)).to.be.revertedWithCustomError(vehicles, "NoPendingTransfer");
  });

  it("an accepted transfer moves only that token to its recipient, even from inside its notifications", async () => {
    const { vehicles, stranger } = await loadFixture(fixture);
    const H = await ethers.getContractFactory("ReentrantHolder");
    const seller = await H.deploy();
    const buyerAccount = await H.deploy();
    const va = await vehicles.getAddress();
    const mintCall = (name) => vehicles.interface.encodeFunctionData("mint", [id(name), id("r"), ref(name)]);
    await seller.call(va, mintCall("VIN-A"));
    await seller.call(va, mintCall("VIN-C"));
    const [a, c] = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).map((l) => l.args.tokenId);
    await seller.call(va, vehicles.interface.encodeFunctionData("offerTransfer", [a, await buyerAccount.getAddress()]));
    // The seller's account, notified of the sale, tries to push another vehicle to someone who never asked.
    await seller.setHook(va, vehicles.interface.encodeFunctionData("transfer", [await seller.getAddress(), stranger.address, c, true, "0x"]));
    // The buyer's account, notified of the purchase, tries to push the vehicle just received on.
    await buyerAccount.setHook(va, vehicles.interface.encodeFunctionData("transfer", [await buyerAccount.getAddress(), stranger.address, a, true, "0x"]));
    await buyerAccount.call(va, vehicles.interface.encodeFunctionData("acceptTransfer", [a]));
    expect(await seller.hookDone()).to.equal(true);
    expect(await seller.hookOk()).to.equal(false);
    expect(await buyerAccount.hookDone()).to.equal(true);
    expect(await buyerAccount.hookOk()).to.equal(false);
    const selector = vehicles.interface.getError("TransfersOnlyByOffer").selector;
    expect(await seller.hookResult()).to.equal(selector);
    expect(await buyerAccount.hookResult()).to.equal(selector);
    expect(await vehicles.tokenOwnerOf(a)).to.equal(await buyerAccount.getAddress());
    expect(await vehicles.tokenOwnerOf(c)).to.equal(await seller.getAddress());
  });

  it("a dealer's account re-entering on the mint gets its second token in conflict, not a second verified one", async () => {
    const { factory, vehicles, relayer, until } = await loadFixture(fixture);
    const owner = await (await ethers.getContractFactory("ReentrantHolder")).deploy();
    const key = ethers.Wallet.createRandom();
    await owner.setKey(key.address);
    const addr = await factory.predictRegistryAddress(id("dealer-reentrant"));
    await factory.createRegistry(id("dealer-reentrant"), await owner.getAddress(), ROLE.DEALER, "Re Auto", "REA", until);
    const dealer2 = await ethers.getContractAt("ServiceRegistry", addr);
    const signer = await owner.getAddress();
    const recordRef = ref("vehicle-verified");
    const args = async () => {
      const v = await validity();
      const sig = await sign(key, dealer2, "IssueVehicle", { signer, vehicleId: id("VIN-9"), contentHash: id("record-v"), recordRefHash: ethers.keccak256(recordRef), ...v });
      return [id("VIN-9"), id("record-v"), recordRef, signer, v, sig];
    };
    const first = await args();
    const second = await args();
    await owner.setHook(addr, dealer2.interface.encodeFunctionData("issueVehicle", second));
    await dealer2.connect(relayer).issueVehicle(...first);
    expect(await owner.hookOk()).to.equal(true);
    const [t1, t2] = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).map((l) => l.args.tokenId);
    expect(await vehicles.verifiedTokenOf(id("VIN-9"))).to.equal(t1);
    expect(await vehicles.statusOf(t1)).to.equal(STATUS.Active);
    expect(await vehicles.statusOf(t2)).to.equal(STATUS.Conflict);
  });

  it("an offer can be cancelled; a cancelled offer cannot be accepted", async () => {
    const { vehicles, privateA, buyer } = await loadFixture(fixture);
    await vehicles.connect(privateA).mint(id("VIN-1"), id("r"), ref("a"));
    const a = await lastVehicleToken(vehicles);
    await vehicles.connect(privateA).offerTransfer(a, buyer.address);
    await vehicles.connect(privateA).cancelTransferOffer(a);
    await expect(vehicles.connect(buyer).acceptTransfer(a)).to.be.revertedWithCustomError(vehicles, "NoPendingTransfer");
    await expect(vehicles.connect(privateA).offerTransfer(a, privateA.address)).to.be.revertedWithCustomError(vehicles, "InvalidRecipient");
  });

  it("LSP4 token type NFT; vehicles numbered, records with unique-id token IDs", async () => {
    const { vehicles, workshop } = await loadFixture(fixture);
    const LSP4_TOKEN_TYPE = "0xe0261fa95db2eb3b5439bd033cda66d56b96f92f243a8228fd87550ed7bdfdb3";
    const LSP8_FORMAT = "0xf675e9361af1c1664c1868cfa3eb97672d6b1a513aa5b81dec34c9ee330e818d";
    expect(await vehicles.getData(LSP4_TOKEN_TYPE)).to.equal(ethers.toBeHex(1, 32));
    expect(await workshop.getData(LSP4_TOKEN_TYPE)).to.equal(ethers.toBeHex(1, 32));
    expect(await vehicles.getData(LSP8_FORMAT)).to.equal(ethers.toBeHex(0, 32));
    expect(await workshop.getData(LSP8_FORMAT)).to.equal(ethers.toBeHex(3, 32)); // UNIQUE_ID
  });
});
