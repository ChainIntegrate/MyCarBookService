// MyCarBook Service with real ChainIntegrate Accounts: LUKSO's Universal Profile, Key Manager and LSP1
// delegate (v0.14.0, the bytecode of the accounts on mainnet), created as up-onboarding's account service
// creates them, with an administrator key and an access key limited to the catalog's calls; operations from
// the account sent through the service's relay (LSP25). test/contracts/service.test.js covers the rest with
// a mock account; here, what only a real account can show.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const {
  installLuksoContracts,
  createAccount,
  relayCall,
  keyCall,
  ADMIN_PERMS,
  ACCESS_PERMS,
  LSP5_ARRAY_KEY,
} = require("../helpers/lukso-account");

const ROLE = { WORKSHOP: 1, DEALER: 4 };
const STATUS = { Active: 1, Superseded: 2 };
const YEAR = 365 * 24 * 3600;
const id = (s) => ethers.id(s);
const ref = (s) => ethers.toUtf8Bytes(`ipfs://Qm${s}`);
const commit = (km, salt) => ethers.solidityPackedKeccak256(["uint256", "bytes32"], [km, salt]);
const permKey = (a) => "0x4b80742de2bf82acb3630000" + a.slice(2).toLowerCase();

// LSP6's refusal of a call outside a key's AllowedCalls: NotAllowedCall(address,address,bytes4).
const NOT_ALLOWED_CALL = ethers.id("NotAllowedCall(address,address,bytes4)").slice(0, 10);
async function expectNotAllowedCall(promise) {
  try {
    await promise;
  } catch (e) {
    const data = e.data || e.info?.error?.data || e.error?.data || "";
    expect(String(data).slice(0, 10)).to.equal(NOT_ALLOWED_CALL, String(e.message).slice(0, 200));
    return;
  }
  expect.fail("expected the Key Manager to refuse the call");
}

const V = [
  { name: "nonce", type: "uint256" },
  { name: "validFrom", type: "uint256" },
  { name: "deadline", type: "uint256" },
];
const TYPES = {
  RecordService: [{ name: "signer", type: "address" }, { name: "payloadHash", type: "bytes32" }, ...V],
  IssueVehicle: [
    { name: "signer", type: "address" },
    { name: "vehicleId", type: "bytes32" },
    { name: "contentHash", type: "bytes32" },
    { name: "recordRefHash", type: "bytes32" },
    ...V,
  ],
  SetOperator: [{ name: "operator", type: "address" }, { name: "enabled", type: "bool" }, ...V],
};
let nonceCounter = 1n;
async function validity() {
  const now = BigInt(await time.latest());
  return { nonce: nonceCounter++, validFrom: now - 60n, deadline: now + 3600n };
}
async function sign(wallet, registry, typeName, value) {
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "MyCarBookServiceRegistry", version: "1", chainId, verifyingContract: await registry.getAddress() };
  return wallet.signTypedData(domain, { [typeName]: TYPES[typeName] }, value);
}

async function fixture() {
  await installLuksoContracts();
  const [chainIntegrate, service, relayer, stranger] = await ethers.getSigners();
  const wallet = async () => {
    const w = ethers.Wallet.createRandom().connect(ethers.provider);
    await service.sendTransaction({ to: w.address, value: ethers.parseEther("1") });
    return w;
  };

  const factory = await (await ethers.getContractFactory("ServiceRegistryFactory")).deploy(chainIntegrate.address);
  const vehicles = await (await ethers.getContractFactory("VehicleRegistry")).deploy("MyCarBook Vehicles", "MCBV", chainIntegrate.address, await factory.getAddress());
  await factory.setVehicleRegistry(await vehicles.getAddress());

  // What MyCarBook would declare in the extension's catalog: the vehicle registry's calls from an account.
  const v = vehicles.interface;
  const calls = [{
    address: await vehicles.getAddress(),
    selectors: ["mint", "updateRecord", "logEntry", "offerTransfer", "cancelTransferOffer", "acceptTransfer"].map((f) => v.getFunction(f).selector),
  }];

  const keys = {};
  for (const k of ["dealerAdmin", "dealerAccess", "buyerAdmin", "buyerAccess", "secondAdmin", "secondAccess", "staff"]) keys[k] = await wallet();
  const dealer = await createAccount({ sender: service, admins: [keys.dealerAdmin], accesses: [keys.dealerAccess], calls });
  const buyer = await createAccount({ sender: service, admins: [keys.buyerAdmin], accesses: [keys.buyerAccess], calls });
  const second = await createAccount({ sender: service, admins: [keys.secondAdmin], accesses: [keys.secondAccess], calls });

  const until = BigInt(await time.latest()) + BigInt(YEAR);
  const registerAddr = await factory.predictRegistryAddress(id("rossi"));
  await factory.createRegistry(id("rossi"), dealer.address, ROLE.DEALER, "Rossi Auto", "RSS", until);
  const register = await ethers.getContractAt("ServiceRegistry", registerAddr);

  return { chainIntegrate, service, relayer, stranger, factory, vehicles, register, dealer, buyer, second, keys };
}

describe("With real ChainIntegrate Accounts (LUKSO v0.14.0)", () => {
  it("the accounts are created as the account service creates them", async () => {
    const { dealer, keys } = await loadFixture(fixture);
    expect(BigInt(await dealer.up.getData(permKey(keys.dealerAdmin.address)))).to.equal(ADMIN_PERMS);
    expect(BigInt(await dealer.up.getData(permKey(keys.dealerAccess.address)))).to.equal(ACCESS_PERMS);
    expect(await dealer.up.owner()).to.equal(await dealer.km.getAddress());
  });

  describe("the business register, owned by a real account", () => {
    it("operators: an administrator key adds one; an access key, which can sign for the account, is refused", async () => {
      const { register, dealer, keys, relayer } = await loadFixture(fixture);
      const add = async (key, operator) => {
        const val = await validity();
        const sig = await sign(key, register, "SetOperator", { operator, enabled: true, ...val });
        return register.connect(relayer).setOperatorSigned(operator, true, val, sig);
      };
      // the access key's signature is valid for the account (ERC-1271 through the Key Manager)...
      const digest = ethers.id("any message");
      const accessSig = keys.dealerAccess.signingKey.sign(digest).serialized;
      expect(await dealer.up.isValidSignature(digest, accessSig)).to.equal("0x1626ba7e");
      // ...but the register asks for an administrator
      await expect(add(keys.dealerAccess, keys.staff.address)).to.be.revertedWithCustomError(register, "NotAdministrator");
      await expect(add(keys.dealerAdmin, keys.staff.address)).to.emit(register, "OperatorChanged");
    });

    it("records: a staff phone records; the owner's own record needs the administrator key; the record goes to the account", async () => {
      const { register, dealer, keys, relayer } = await loadFixture(fixture);
      const val0 = await validity();
      await register.connect(relayer).setOperatorSigned(keys.staff.address, true, val0, await sign(keys.dealerAdmin, register, "SetOperator", { operator: keys.staff.address, enabled: true, ...val0 }));

      const rec = async (key, signer) => {
        const p = { recordId: id(`r${Math.random()}`), vehicleId: id("VIN-1"), serviceDate: BigInt(await time.latest()) - 3600n, kmCommitment: commit(50000, id("s")), contentHash: id("c"), contentRef: ref("c"), corrects: ethers.ZeroHash };
        const val = await validity();
        const sig = await sign(key, register, "RecordService", { signer, payloadHash: await register.hashPayload(p), ...val });
        return { p, tx: register.connect(relayer).recordService(p, signer, val, sig) };
      };
      const byStaff = await rec(keys.staff, keys.staff.address);
      await expect(byStaff.tx).to.emit(register, "ServiceRecorded");
      expect(await register.tokenOwnerOf(byStaff.p.recordId)).to.equal(dealer.address);

      await expect((await rec(keys.dealerAccess, dealer.address)).tx).to.be.revertedWithCustomError(register, "NotAdministrator");
      await expect((await rec(keys.dealerAdmin, dealer.address)).tx).to.emit(register, "ServiceRecorded");
    });
  });

  describe("a vehicle from the dealer to its owners", () => {
    async function issued() {
      const f = await loadFixture(fixture);
      const { register, dealer, keys, relayer, vehicles } = f;
      const val = await validity();
      const recordRef = ref("vehicle");
      const sig = await sign(keys.dealerAdmin, register, "IssueVehicle", { signer: dealer.address, vehicleId: id("VIN-1"), contentHash: id("v"), recordRefHash: ethers.keccak256(recordRef), ...val });
      await register.connect(relayer).issueVehicle(id("VIN-1"), id("v"), recordRef, dealer.address, val, sig);
      const tokenId = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).at(-1).args.tokenId;
      return { ...f, tokenId };
    }

    it("the dealer issues it (administrator key; an access key is refused) and its account receives it", async () => {
      const { register, dealer, keys, relayer, vehicles, tokenId } = await issued();
      expect(await vehicles.tokenOwnerOf(tokenId)).to.equal(dealer.address);
      expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(tokenId);
      // LUKSO's LSP1 delegate listed the vehicle registry among the account's assets
      expect(BigInt(await dealer.up.getData(LSP5_ARRAY_KEY))).to.equal(1n);

      const val = await validity();
      const recordRef = ref("other");
      const sig = await sign(keys.dealerAccess, register, "IssueVehicle", { signer: dealer.address, vehicleId: id("VIN-2"), contentHash: id("v"), recordRefHash: ethers.keccak256(recordRef), ...val });
      await expect(register.connect(relayer).issueVehicle(id("VIN-2"), id("v"), recordRef, dealer.address, val, sig)).to.be.revertedWithCustomError(register, "NotAdministrator");
    });

    it("sold, then sold again: dealer → first owner → second owner, each step offered and accepted, the service paying; still verified", async () => {
      const { dealer, buyer, second, keys, service, vehicles, register, tokenId } = await issued();
      const to = await vehicles.getAddress();

      // the dealer offers it to the buyer (dealer's administrator computer), the buyer accepts (an access computer)
      await (await relayCall({ account: dealer, key: keys.dealerAdmin, relayer: service, to, data: vehicles.interface.encodeFunctionData("offerTransfer", [tokenId, buyer.address]) })).send();
      const acceptBuyer = await relayCall({ account: buyer, key: keys.buyerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("acceptTransfer", [tokenId]) });
      const r1 = await (await acceptBuyer.send()).wait();
      expect(await vehicles.tokenOwnerOf(tokenId)).to.equal(buyer.address);
      expect(BigInt(await buyer.up.getData(LSP5_ARRAY_KEY))).to.equal(1n);
      expect(BigInt(await dealer.up.getData(LSP5_ARRAY_KEY) || "0x0")).to.equal(0n); // gone from the dealer's assets
      // the same relayed signature cannot be used again
      await expect(acceptBuyer.send()).to.be.reverted;

      // the first owner logs an entry and resells it
      await (await relayCall({ account: buyer, key: keys.buyerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("logEntry", [tokenId, commit(30000, id("s")), id("e"), ref("e")]) })).send();
      await (await relayCall({ account: buyer, key: keys.buyerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("offerTransfer", [tokenId, second.address]) })).send();
      await (await (await relayCall({ account: second, key: keys.secondAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("acceptTransfer", [tokenId]) })).send()).wait();
      expect(await vehicles.tokenOwnerOf(tokenId)).to.equal(second.address);

      // still the verified vehicle issued by the dealer's register
      const v = await vehicles.vehicleOf(tokenId);
      expect(v.issuer).to.equal(await register.getAddress());
      expect(v.issuerRole).to.equal(ROLE.DEALER);
      expect(await vehicles.statusOf(tokenId)).to.equal(STATUS.Active);
      expect(await vehicles.verifiedTokenOf(id("VIN-1"))).to.equal(tokenId);
      console.log(`      gas of an acceptance (with LUKSO's LSP1 delegates on both accounts, through the relay): ${r1.gasUsed}`);
    });

    it("the account refuses an access key's call outside the catalog, whoever sends it", async () => {
      const { buyer, dealer, keys, service, vehicles, factory, tokenId } = await issued();
      const to = await vehicles.getAddress();
      // the LSP8 transfer function is not in the catalog
      const direct = await relayCall({ account: dealer, key: keys.dealerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("transfer", [dealer.address, buyer.address, tokenId, true, "0x"]) });
      await expectNotAllowedCall(direct.send());
      // another contract (the factory), sent by the key itself paying its gas
      await expectNotAllowedCall(keyCall({ account: buyer, key: keys.buyerAccess, to: await factory.getAddress(), data: factory.interface.encodeFunctionData("registryCount") }));
      // the administrator key can (it has no allowed-call limit): the account's owner decides
      await expect(keyCall({ account: buyer, key: keys.buyerAdmin, to: await factory.getAddress(), data: factory.interface.encodeFunctionData("registryCount") })).to.not.be.reverted;
    });

    it("a private owner registers a vehicle from an access computer; a stranger cannot accept an offer made to someone else", async () => {
      const { buyer, second, keys, service, vehicles, stranger } = await issued();
      const to = await vehicles.getAddress();
      await (await relayCall({ account: buyer, key: keys.buyerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("mint", [id("VIN-9"), id("r"), ref("r")]) })).send();
      const tokenId = (await vehicles.queryFilter(vehicles.filters.VehicleMinted())).at(-1).args.tokenId;
      expect(await vehicles.tokenOwnerOf(tokenId)).to.equal(buyer.address);
      await (await relayCall({ account: buyer, key: keys.buyerAccess, relayer: service, to, data: vehicles.interface.encodeFunctionData("offerTransfer", [tokenId, second.address]) })).send();
      await expect(vehicles.connect(stranger).acceptTransfer(tokenId)).to.be.revertedWithCustomError(vehicles, "NotOfferedTo");
    });
  });
});
