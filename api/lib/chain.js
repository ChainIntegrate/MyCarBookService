"use strict";
// What the API reads on the network: signatures of accounts (ERC-1271), administrator keys (LSP6), cars held,
// the business registers made by CarTrace's factory and their state.
const { ethers } = require("ethers");

const ERC1271_OK = "0x1626ba7e";
const PERMISSIONS_PREFIX = "0x4b80742de2bf82acb3630000";
const EDITPERMISSIONS = 0x4n;
const NO_SUCH_CAR = ethers.id("LSP8NonExistentTokenId(bytes32)").slice(0, 10);
const LSP4_NAME = ethers.id("LSP4TokenName");

const ACCOUNT_ABI = ["function isValidSignature(bytes32,bytes) view returns (bytes4)", "function getData(bytes32) view returns (bytes)", "function owner() view returns (address)"];
const FACTORY_ABI = ["function registryCount() view returns (uint256)", "function registries(uint256,uint256) view returns (address[])", "function isRegistry(address) view returns (bool)", "function isActive(address) view returns (bool)", "function roleOf(address) view returns (uint8)", "function activeUntil(address) view returns (uint64)"];
const REGISTER_ABI = ["function owner() view returns (address)", "function isOperator(address) view returns (bool)", "function getData(bytes32) view returns (bytes)"];
const VEHICLES_ABI = ["function balanceOf(address) view returns (uint256)", "function tokenOwnerOf(bytes32) view returns (address)"];

function createChain({ provider, factory, vehicleRegistry, registersTtlMs = 5 * 60 * 1000 }) {
  const fac = new ethers.Contract(factory, FACTORY_ABI, provider);
  const veh = new ethers.Contract(vehicleRegistry, VEHICLES_ABI, provider);
  let cache = { at: 0, list: [] };

  async function isValidSignature(account, hash, signature) {
    const code = await provider.getCode(account);
    if (code === "0x") {
      try { return ethers.recoverAddress(hash, signature) === ethers.getAddress(account); } catch { return false; }
    }
    try { return (await new ethers.Contract(account, ACCOUNT_ABI, provider).isValidSignature(hash, signature)) === ERC1271_OK; } catch { return false; }
  }

  /** As ServiceRegistry.isAdministrator: the account itself, a key with EDITPERMISSIONS on it, or its direct owner. */
  async function isAdministrator(account, key) {
    if (ethers.getAddress(account) === ethers.getAddress(key)) return true;
    const c = new ethers.Contract(account, ACCOUNT_ABI, provider);
    try {
      const p = await c.getData(PERMISSIONS_PREFIX + key.slice(2).toLowerCase());
      if (p && ethers.dataLength(p) === 32 && (BigInt(p) & EDITPERMISSIONS) !== 0n) return true;
    } catch { /* not an LSP6 account */ }
    try { return ethers.getAddress(await c.owner()) === ethers.getAddress(key); } catch { return false; }
  }

  /** Who holds a car now, or null when the registry has no such car. Any other failure is an error, never "nobody". */
  async function holderOf(tokenId) {
    try { return ethers.getAddress(await veh.tokenOwnerOf(tokenId)); } catch (e) {
      if (typeof e.data === "string" && e.data.startsWith(NO_SUCH_CAR)) return null;
      throw e;
    }
  }

  const carsOf = async (account) => Number(await veh.balanceOf(account));

  /** Every register of the factory with its owner, read again at most every `registersTtlMs`. */
  async function allRegisters() {
    if (Date.now() - cache.at < registersTtlMs) return cache.list;
    const n = Number(await fac.registryCount());
    const addrs = n ? await fac.registries(0, n) : [];
    const list = await Promise.all(addrs.map(async (a) => ({ address: ethers.getAddress(a), owner: ethers.getAddress(await new ethers.Contract(a, REGISTER_ABI, provider).owner()) })));
    cache = { at: Date.now(), list };
    return list;
  }

  /** The account's registers, each with its state read now. */
  async function registersOf(account) {
    const mine = (await allRegisters()).filter((r) => r.owner === ethers.getAddress(account));
    return Promise.all(mine.map((r) => describe(r.address)));
  }

  async function describe(address) {
    const r = new ethers.Contract(address, REGISTER_ABI, provider);
    const [active, role, until, rawName] = await Promise.all([fac.isActive(address), fac.roleOf(address), fac.activeUntil(address), r.getData(LSP4_NAME)]);
    let name = "";
    try { name = rawName && rawName !== "0x" ? ethers.toUtf8String(rawName) : ""; } catch { /* not text */ }
    return { address: ethers.getAddress(address), name, role: Number(role), active, activeUntil: Number(until) };
  }

  /** A key of a business's staff (an operator of the register), for an active register of the factory. */
  async function operatorOf(register, key) {
    if (!(await fac.isRegistry(register))) return { ok: false, problem: "not_a_register" };
    if (!(await fac.isActive(register))) return { ok: false, problem: "register_not_active" };
    if (!(await new ethers.Contract(register, REGISTER_ABI, provider).isOperator(key))) return { ok: false, problem: "not_an_operator" };
    return { ok: true };
  }

  return { isValidSignature, isAdministrator, holderOf, carsOf, registersOf, operatorOf, invalidateRegisters: () => { cache.at = 0; } };
}

module.exports = { createChain };
