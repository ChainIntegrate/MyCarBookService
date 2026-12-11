// Real ChainIntegrate Accounts for the tests: LUKSO's own contracts (v0.14.0 bytecode, at their official
// addresses, from up-onboarding's test/fixtures/lukso-contracts.json) and the same creation the account
// service makes (up-onboarding shared/deploy.js): one LSP23 `deployERC1167Proxies` call whose
// post-deployment module writes LUKSO's LSP1 delegate and the keys with their permissions, then hands the
// profile to its Key Manager. Keys:
//   admin  — 0x7f3f06, what LUKSO's extension gives its main key (EDITPERMISSIONS included);
//   access — CALL limited by LSP6 AllowedCalls, SETDATA, SIGN, EXECUTE_RELAY_CALL (no EDITPERMISSIONS).
// And the account service's relay (up-onboarding shared/relay.js): LSP25 `executeRelayCall`, signed by a
// key of the account, sent and paid by the service.
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

const FACTORY = "0x2300000A84D25dF63081feAa37ba6b62C4c89a30";
const POST_MODULE = "0x000000000066093407b6704B89793beFfD0D8F00";
const UP_IMPL = "0x3024D38EA2434BA6635003Dc1BDC0daB5882ED4F";
const KM_IMPL = "0x2Fe3AeD98684E7351aD2D408A43cE09a738BF8a4";
const URD = "0x7870C5B8BC9572A8001C3f96f7ff59961B23500D";

const ADMIN_PERMS = 0x7f3f06n;
const ACCESS_PERMS = 0x800n | 0x40000n | 0x200000n | 0x400000n;
const URD_PERMS = 0x60080n;

const URD_KEY = "0x0cfc51aec37c55a4d0b1a65c6255c4bf2fbdf6277f3cc0730c45b828b6db8b47";
const ARRAY_KEY = "0xdf30dba06db6a30e65354d9a64c609861f089545ca58c6b4dbe31a5f338cb0e3";
const LSP5_ARRAY_KEY = "0x6460ee3c0aac563ccbf76d6e1d07bada78e3a9514e6382b736ed3f478ab7b90b"; // LSP5ReceivedAssets[]
const indexKey = (i) => ARRAY_KEY.slice(0, 34) + BigInt(i).toString(16).padStart(32, "0");
const permKey = (a) => "0x4b80742de2bf82acb3630000" + a.slice(2).toLowerCase();
const allowedCallsKey = (a) => "0x4b80742de2bf393a64c70000" + a.slice(2).toLowerCase();
const permValue = (p) => ethers.zeroPadValue(ethers.toBeHex(p), 32);

const FACTORY_IFACE = new ethers.Interface([
  "function deployERC1167Proxies((bytes32 salt,uint256 fundingAmount,address implementationContract,bytes initializationCalldata) primary,(uint256 fundingAmount,address implementationContract,bytes initializationCalldata,bool addPrimaryContractAddress,bytes extraInitializationParams) secondary,address postDeploymentModule,bytes postDeploymentModuleCalldata) payable returns (address,address)",
  "function computeERC1167Addresses((bytes32 salt,uint256 fundingAmount,address implementationContract,bytes initializationCalldata) primary,(uint256 fundingAmount,address implementationContract,bytes initializationCalldata,bool addPrimaryContractAddress,bytes extraInitializationParams) secondary,address postDeploymentModule,bytes postDeploymentModuleCalldata) view returns (address,address)",
]);
const UP_IFACE = new ethers.Interface([
  "function initialize(address)",
  "function owner() view returns (address)",
  "function getData(bytes32) view returns (bytes)",
  "function execute(uint256 operationType, address target, uint256 value, bytes data) returns (bytes)",
  "function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)",
]);
const KM_IFACE = new ethers.Interface([
  "function execute(bytes payload) payable returns (bytes)",
  "function executeRelayCall(bytes signature, uint256 nonce, uint256 validityTimestamps, bytes payload) payable returns (bytes)",
  "function getNonce(address from, uint128 channelId) view returns (uint256)",
]);

/** Puts LUKSO's contracts at their official addresses on the local network. */
async function installLuksoContracts() {
  const fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "lukso-contracts.json")));
  for (const [addr, v] of Object.entries(fixtures)) {
    if (addr.startsWith("0x")) await ethers.provider.send("hardhat_setCode", [addr, v.code]);
  }
}

/**
 * The AllowedCalls of an access key, in the catalog's format: one entry per function, call type CALL only,
 * any interface. `calls`: [{ address, selectors: [...] }].
 */
function allowedCalls(calls) {
  const entries = [];
  for (const c of calls) {
    for (const sel of c.selectors) entries.push("0x0020", ethers.concat(["0x00000002", c.address, "0xffffffff", sel]));
  }
  return entries.length ? ethers.concat(entries) : "0x";
}

/**
 * Creates an account as the account service does. `admins` and `accesses` are wallets; `calls` the
 * access keys' allowed calls. Returns { address, up, km }.
 */
async function createAccount({ sender, admins = [], accesses = [], calls = [], salt = ethers.hexlify(ethers.randomBytes(32)) }) {
  const all = [{ address: URD, perms: URD_PERMS }]
    .concat(admins.map((w) => ({ address: w.address, perms: ADMIN_PERMS })))
    .concat(accesses.map((w) => ({ address: w.address, perms: ACCESS_PERMS, access: true })));
  const keys = [URD_KEY, ARRAY_KEY];
  const values = [URD, ethers.toBeHex(all.length, 16)];
  all.forEach((c, i) => {
    keys.push(indexKey(i), permKey(c.address));
    values.push(c.address, permValue(c.perms));
    if (c.access) {
      keys.push(allowedCallsKey(c.address));
      values.push(allowedCalls(calls));
    }
  });
  const args = [
    { salt, fundingAmount: 0n, implementationContract: UP_IMPL, initializationCalldata: UP_IFACE.encodeFunctionData("initialize", [POST_MODULE]) },
    { fundingAmount: 0n, implementationContract: KM_IMPL, initializationCalldata: "0xc4d66de8", addPrimaryContractAddress: true, extraInitializationParams: "0x" },
    POST_MODULE,
    ethers.AbiCoder.defaultAbiCoder().encode(["bytes32[]", "bytes[]"], [keys, values]),
  ];
  const factory = new ethers.Contract(FACTORY, FACTORY_IFACE, sender);
  const [upAddr, kmAddr] = await factory.computeERC1167Addresses(...args);
  await (await factory.deployERC1167Proxies(...args)).wait();
  const up = new ethers.Contract(upAddr, UP_IFACE, sender);
  const km = new ethers.Contract(kmAddr, KM_IFACE, sender);
  if ((await up.owner()) !== kmAddr) throw new Error("account not handed to its Key Manager");
  return { address: upAddr, up, km };
}

/**
 * A call from the account (`execute(CALL, to, 0, data)`), signed by `key` and sent through the account
 * service's relay (LSP25), which `relayer` pays. Returns the transaction.
 */
async function relayCall({ account, key, relayer, to, data, seconds = 600 }) {
  const { chainId } = await ethers.provider.getNetwork();
  const payload = UP_IFACE.encodeFunctionData("execute", [0, to, 0, data]);
  const nonce = await account.km.getNonce(key.address, 0);
  const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
  const validity = (now << 128n) | (now + BigInt(seconds));
  const message = ethers.solidityPacked(
    ["uint256", "uint256", "uint256", "uint256", "uint256", "bytes"],
    [25n, chainId, nonce, validity, 0n, payload]
  );
  const digest = ethers.keccak256(ethers.concat(["0x1900", await account.km.getAddress(), message]));
  const signature = key.signingKey.sign(digest).serialized;
  const send = () => account.km.connect(relayer).executeRelayCall(signature, nonce, validity, payload);
  return { send, signature, nonce, validity, payload };
}

/** A direct call from the account by one of its keys (the key pays): Key Manager `execute`. */
function keyCall({ account, key, to, data }) {
  return account.km.connect(key).execute(UP_IFACE.encodeFunctionData("execute", [0, to, 0, data]));
}

module.exports = {
  installLuksoContracts,
  createAccount,
  relayCall,
  keyCall,
  allowedCalls,
  ADMIN_PERMS,
  ACCESS_PERMS,
  LSP5_ARRAY_KEY,
  URD,
};
