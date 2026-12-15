"use strict";
// CarTrace operator page, for ChainIntegrate only (operator.html: not linked, not indexed). ChainIntegrate's
// Universal Profile, owner of the factory and of the vehicle registry, signs and pays every operation in
// its own wallet (LUKSO's Universal Profile extension, UP Wallet or any wallet found through EIP-6963; the
// ChainIntegrate Account extension is left out: it never signs ChainIntegrate's own administration).
//
// What it does: lists the business registers (role, end date, records); creates one (the business's
// account, role, name, symbol, end date); renews or ends one; names the arbiter; adds or removes a factory
// on the vehicle registry; adds the vehicle registry to the profile's LSP12IssuedAssets[].
// Nothing here is secret: the page reads public data and asks the wallet to sign; the contracts refuse
// anyone but their owner.

const { JsonRpcProvider, FetchRequest, Contract, Interface, getAddress, isAddress, hexlify, keccak256, randomBytes, toUtf8String, id } = require("ethers");
const L = require("./lsp");
const CONFIG = require("./config.json");

const EXPLORER = Number(CONFIG.chainId) === 42 ? "https://explorer.execution.mainnet.lukso.network" : null;
const NOT_FOR_ADMIN = ["it.chainintegrate.account"];
const GATEWAY = (CONFIG.ipfsGateway || "https://ipfs.chainintegrate.it").replace(/\/$/, "") + "/ipfs/";

const FACTORY_ABI = [
  "function owner() view returns (address)",
  "function VERSION() view returns (uint256)",
  "function vehicleRegistry() view returns (address)",
  "function registryCount() view returns (uint256)",
  "function registries(uint256 start, uint256 count) view returns (address[])",
  "function roleOf(address) view returns (uint8)",
  "function activeUntil(address) view returns (uint64)",
  "function isRegistry(address) view returns (bool)",
  "function predictRegistryAddress(bytes32 salt) view returns (address)",
  "function createRegistry(bytes32 salt, address registryOwner, uint8 role, string name, string symbol, uint64 activeUntil)",
  "function setActiveUntil(address registry, uint64 activeUntil)",
];
const REGISTRY_ABI = ["function owner() view returns (address)", "function getData(bytes32) view returns (bytes)", "function totalSupply() view returns (uint256)"];
const VEHICLES_ABI = [
  "function owner() view returns (address)",
  "function arbiter() view returns (address)",
  "function totalSupply() view returns (uint256)",
  "function isFactory(address) view returns (bool)",
  "function getData(bytes32) view returns (bytes)",
  "function setData(bytes32, bytes)",
  "function setArbiter(address)",
  "function setFactory(address, bool)",
  "event FactorySet(address indexed factory, bool enabled)",
];
const UP_ABI = [
  "function getData(bytes32) view returns (bytes)",
  "function setDataBatch(bytes32[] keys, bytes[] values)",
  "function supportsInterface(bytes4) view returns (bool)",
];

const T = {
  it: {
    lang: "English",
    title: "CarTrace · Operatore",
    tagline: "Registri delle aziende, arbitro e factory (solo ChainIntegrate).",
    connect: "Collega il wallet della UP di ChainIntegrate",
    chooseWallet: "Scegli il wallet",
    walletHint: "Il tuo wallet non compare? Se chiede di abilitare questo sito (l'estensione Universal Profile lo fa al primo uso), consentilo dal wallet e premi di nuovo Collega.",
    noWallet: "Nessun wallet trovato: installa l'estensione Universal Profile di LUKSO o UP Wallet. Se è già installata, abilita questo sito dal wallet e premi di nuovo Collega.",
    wrongNetwork: (c) => `Il wallet è sulla rete ${c}: passa a LUKSO (${CONFIG.chainId}).`,
    reserved: "Accesso riservato: questo account non è il proprietario dei contratti di CarTrace.",
    connected: (a) => `Collegato: ${a}, proprietario della factory.`,
    vehiclesOtherOwner: (o) => `Attenzione: il registro veicoli ha un altro proprietario (${o}).`,
    registers: "Registri delle aziende",
    none: "Nessun registro.",
    colName: "Azienda",
    colRole: "Ruolo",
    colOwner: "Titolare",
    colUntil: "Attivo fino al",
    colRecords: "Interventi",
    active: "attivo",
    ended: "scaduto",
    renew: "Rinnova",
    plusYear: "+1 anno",
    setDate: "Imposta data",
    endNow: "Chiudi ora",
    confirmEnd: (n) => `Chiudere subito il registro "${n}"? Non potrà più registrare interventi finché non lo rinnovi.`,
    newRegister: "Nuovo registro",
    company: "Nome dell'azienda",
    symbol: "Sigla (maiuscole o cifre, 3-8)",
    role: "Ruolo",
    owner: "Account ChainIntegrate dell'azienda (0x…)",
    ownerHint: "La UP dell'azienda: sarà la titolare del registro e creerà la sua chiave dei dati al primo accesso.",
    until: "Attivo fino al",
    badOwner: "Indirizzo del titolare non valido.",
    ownerNotProfile: "L'indirizzo del titolare non è una Universal Profile.",
    badName: "Scrivi il nome dell'azienda.",
    badSymbol: "Sigla: 3-8 lettere maiuscole o cifre.",
    badDate: "Scegli una data futura.",
    create: "Crea il registro",
    created: (n) => `Registro di "${n}" creato.`,
    address: "Indirizzo del registro",
    block: "Blocco",
    nextBusiness: "All'azienda: accederà dall'area aziende di CarTrace con il suo ChainIntegrate Account; al primo accesso sceglierà la password dei dati e riceverà il codice di recupero, che ChainIntegrate non vede.",
    vehicles: "Registro veicoli",
    vehiclesCount: (n) => `Veicoli: ${n}`,
    arbiter: "Arbitro",
    noArbiter: "nessuno",
    arbiterNew: "Nuovo arbitro (0x…)",
    setArbiter: "Nomina arbitro",
    badArbiter: "Indirizzo dell'arbitro non valido.",
    arbiterSet: "Arbitro nominato.",
    factories: "Factory abilitate",
    factoryCurrent: "attuale",
    factoryNew: "Nuova factory (0x…)",
    addFactory: "Abilita factory",
    removeFactory: "Disabilita",
    confirmRemove: (a) => `Disabilitare la factory ${a}? I suoi registri non potranno più emettere veicoli certificati.`,
    badFactory: "Non è una factory di CarTrace (manca VERSION o il collegamento al registro veicoli).",
    factorySet: "Factory aggiornata.",
    lsp12: "Creatore verificato (LSP12IssuedAssets)",
    lsp12Listed: "Il registro veicoli è già tra gli asset emessi dalla UP: il creatore risulta verificato.",
    lsp12Missing: "Il registro veicoli non è ancora tra gli asset emessi dalla UP.",
    lsp12Add: "Aggiungi agli asset emessi",
    lsp12Done: "Aggiunto agli asset emessi.",
    lsp12NotUp: "L'account collegato non è una Universal Profile: LSP12 non si applica.",
    card: "Scheda della collezione (LSP4Metadata)",
    cardNone: "Nessuna scheda: la collezione non ha ancora immagine e descrizione.",
    cardBroken: (m) => `La scheda attuale non si legge: ${m}`,
    cardInput: "Nuova scheda: ipfs://… (dal comando sul server)",
    cardCheck: "Verifica",
    cardPreview: "Anteprima della nuova scheda: file e immagini verificati sul nodo IPFS.",
    cardPublish: "Pubblica sul registro veicoli",
    cardSame: "È già la scheda pubblicata.",
    cardBad: (m) => `Scheda non valida: ${m}`,
    cardDone: "Scheda pubblicata.",
    confirmWallet: "Conferma nel wallet…",
    waiting: "In attesa della conferma della rete…",
    done: "Fatto.",
    reverted: "La transazione è stata rifiutata dal contratto.",
    failed: (m) => `Non riuscito: ${m}`,
    rejected: "Annullato nel wallet.",
    refresh: "Aggiorna",
  },
  en: {
    lang: "Italiano",
    title: "CarTrace · Operator",
    tagline: "Business registers, arbiter and factories (ChainIntegrate only).",
    connect: "Connect the wallet of ChainIntegrate's UP",
    chooseWallet: "Choose the wallet",
    walletHint: "Your wallet is missing? If it asks to enable this site (the Universal Profile extension does at first use), allow it in the wallet and press Connect again.",
    noWallet: "No wallet found: install LUKSO's Universal Profile extension or UP Wallet. If it is installed, enable this site in the wallet and press Connect again.",
    wrongNetwork: (c) => `The wallet is on network ${c}: switch to LUKSO (${CONFIG.chainId}).`,
    reserved: "Restricted: this account is not the owner of CarTrace's contracts.",
    connected: (a) => `Connected: ${a}, the factory's owner.`,
    vehiclesOtherOwner: (o) => `Warning: the vehicle registry has another owner (${o}).`,
    registers: "Business registers",
    none: "No registers.",
    colName: "Business",
    colRole: "Role",
    colOwner: "Owner",
    colUntil: "Active until",
    colRecords: "Services",
    active: "active",
    ended: "ended",
    renew: "Renew",
    plusYear: "+1 year",
    setDate: "Set date",
    endNow: "End now",
    confirmEnd: (n) => `End the register "${n}" now? It cannot record services until you renew it.`,
    newRegister: "New register",
    company: "Business name",
    symbol: "Symbol (capitals or digits, 3-8)",
    role: "Role",
    owner: "The business's ChainIntegrate account (0x…)",
    ownerHint: "The business's UP: it will own the register and make its data key at the first sign-in.",
    until: "Active until",
    badOwner: "Invalid owner address.",
    ownerNotProfile: "The owner's address is not a Universal Profile.",
    badName: "Type the business's name.",
    badSymbol: "Symbol: 3-8 capitals or digits.",
    badDate: "Choose a future date.",
    create: "Create the register",
    created: (n) => `Register of "${n}" created.`,
    address: "Register address",
    block: "Block",
    nextBusiness: "For the business: it signs in from CarTrace's business area with its ChainIntegrate Account; at the first sign-in it chooses the data password and gets the recovery code, which ChainIntegrate never sees.",
    vehicles: "Vehicle registry",
    vehiclesCount: (n) => `Vehicles: ${n}`,
    arbiter: "Arbiter",
    noArbiter: "none",
    arbiterNew: "New arbiter (0x…)",
    setArbiter: "Name the arbiter",
    badArbiter: "Invalid arbiter address.",
    arbiterSet: "Arbiter named.",
    factories: "Factories enabled",
    factoryCurrent: "current",
    factoryNew: "New factory (0x…)",
    addFactory: "Enable factory",
    removeFactory: "Disable",
    confirmRemove: (a) => `Disable the factory ${a}? Its registers will no longer issue certified vehicles.`,
    badFactory: "Not a CarTrace factory (no VERSION or no link to the vehicle registry).",
    factorySet: "Factory updated.",
    lsp12: "Verified creator (LSP12IssuedAssets)",
    lsp12Listed: "The vehicle registry is already among the UP's issued assets: the creator shows as verified.",
    lsp12Missing: "The vehicle registry is not yet among the UP's issued assets.",
    lsp12Add: "Add to the issued assets",
    lsp12Done: "Added to the issued assets.",
    lsp12NotUp: "The connected account is not a Universal Profile: LSP12 does not apply.",
    card: "Collection card (LSP4Metadata)",
    cardNone: "No card: the collection has no image or description yet.",
    cardBroken: (m) => `The current card cannot be read: ${m}`,
    cardInput: "New card: ipfs://… (from the command on the server)",
    cardCheck: "Check",
    cardPreview: "Preview of the new card: file and images checked on the IPFS node.",
    cardPublish: "Publish on the vehicle registry",
    cardSame: "It is already the published card.",
    cardBad: (m) => `Invalid card: ${m}`,
    cardDone: "Card published.",
    confirmWallet: "Confirm in the wallet…",
    waiting: "Waiting for the network to confirm…",
    done: "Done.",
    reverted: "The contract refused the transaction.",
    failed: (m) => `Failed: ${m}`,
    rejected: "Cancelled in the wallet.",
    refresh: "Refresh",
  },
};

// Readings go through CarTrace's /api/rpc (ChainIntegrate's node, whose key stays on the server): one call per
// request, with the header /api/ asks of every POST.
function readProvider() {
  const url = /^https?:/.test(CONFIG.rpc) ? CONFIG.rpc : new URL(CONFIG.rpc, location.origin).href;
  const req = new FetchRequest(url);
  req.setHeader("x-cartrace", "1");
  return new JsonRpcProvider(req, Number(CONFIG.chainId), { staticNetwork: true, batchMaxCount: 1 });
}

const st = {
  lang: (() => { try { return localStorage.getItem("cartrace.ops.lang") || "it"; } catch { return "it"; } })(),
  provider: readProvider(),
  wallets: [],
  wallet: null,
  account: null,
  isProfile: false,
  data: null, // { registers, vehiclesOwner, arbiter, vehicleCount, factories, lsp12Listed }
  form: { name: "", symbol: "", owner: "", role: "1", until: L.dateInput(L.plusOneYear(Date.now() / 1000)) },
  renewDate: {},
  arbiterInput: "",
  factoryInput: "",
  cardInput: "",
  cardNew: null, // { url, value, card } after "Check"
  result: null,
  msg: null,
  busy: null,
};
const t = () => T[st.lang] || T.it;
const factory = () => new Contract(CONFIG.factory, FACTORY_ABI, st.provider);
const vehicles = () => new Contract(CONFIG.vehicleRegistry, VEHICLES_ABI, st.provider);

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const btn = (label, onclick, cls = "") => h("button", { type: "button", class: cls, onclick, disabled: st.busy ? true : null }, label);
const say = (text, cls = "err") => { st.msg = { text, cls }; st.busy = null; render(); };
const short = (a) => a.slice(0, 8) + "…" + a.slice(-6);
const link = (addr, text) => (EXPLORER ? h("a", { href: `${EXPLORER}/address/${addr}`, target: "_blank", rel: "noopener", class: "mono" }, text || addr) : h("span", { class: "mono" }, text || addr));
const errText = (e) => (e && (e.code === 4001 || e.code === "ACTION_REJECTED") ? t().rejected : t().failed((e && (e.shortMessage || e.message)) || "?"));
const fmtDate = (s) => new Date(Number(s) * 1000).toLocaleDateString(st.lang === "it" ? "it-IT" : "en-GB", { day: "2-digit", month: "short", year: "numeric" });
const now = () => Math.floor(Date.now() / 1000);

// ------------------------------------------------------------------------------------------------
// Wallet
// ------------------------------------------------------------------------------------------------

function discover() {
  return new Promise((resolve) => {
    const found = new Map();
    const on = (ev) => {
      const d = ev.detail;
      if (d && d.info && d.provider && !NOT_FOR_ADMIN.includes(d.info.rdns)) found.set(d.info.uuid || d.info.rdns, d);
    };
    window.addEventListener("eip6963:announceProvider", on);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", on);
      const list = [...found.values()];
      // Wallets that only inject a global (the Universal Profile extension as window.lukso, older wallets as
      // window.ethereum) are listed too, unless the same provider has already announced itself.
      const known = (p) => list.some((w) => w.provider === p);
      if (window.lukso && !known(window.lukso)) list.push({ info: { name: "Universal Profile (window.lukso)", rdns: "window.lukso", uuid: "lukso" }, provider: window.lukso });
      if (window.ethereum && !known(window.ethereum)) list.push({ info: { name: "Browser wallet (window.ethereum)", rdns: "window.ethereum", uuid: "ethereum" }, provider: window.ethereum });
      resolve(list);
    }, 800);
  });
}

async function start() {
  st.msg = null;
  st.wallets = await discover();
  if (!st.wallets.length) return say(t().noWallet);
  if (st.wallets.length === 1) return connect(st.wallets[0]);
  render();
}

async function connect(w) {
  st.msg = null;
  try {
    const [account] = await w.provider.request({ method: "eth_requestAccounts" });
    const chainId = Number(await w.provider.request({ method: "eth_chainId" }));
    if (chainId !== Number(CONFIG.chainId)) return say(t().wrongNetwork(chainId));
    const owner = getAddress(await factory().owner());
    if (getAddress(account) !== owner) return say(t().reserved);
    st.wallet = w;
    st.account = owner;
    st.isProfile = (await st.provider.getCode(owner)) !== "0x" && (await new Contract(owner, UP_ABI, st.provider).supportsInterface(L.INTERFACE_LSP0).catch(() => false));
    st.msg = { text: t().connected(owner), cls: "ok" };
    await load();
  } catch (e) {
    say(errText(e));
  }
}

function decodeName(raw) {
  if (!raw || raw === "0x") return "";
  try { return toUtf8String(raw); } catch { return ""; }
}

async function load() {
  const f = factory();
  const v = vehicles();
  const n = Number(await f.registryCount());
  const list = n ? await f.registries(0, n) : [];
  const registers = await Promise.all(list.map(async (a) => {
    const r = new Contract(a, REGISTRY_ABI, st.provider);
    const [name, owner, supply, role, until] = await Promise.all([r.getData(id("LSP4TokenName")), r.owner(), r.totalSupply(), f.roleOf(a), f.activeUntil(a)]);
    return { address: a, name: decodeName(name), owner, records: Number(supply), role: Number(role), until: Number(until) };
  }));
  const [vehiclesOwner, arbiter, vehicleCount, cardValue] = await Promise.all([v.owner(), v.arbiter(), v.totalSupply(), v.getData(L.LSP4_METADATA_KEY)]);
  let card = null;
  if (cardValue && cardValue !== "0x") {
    const ref = L.decodeVerifiableUri(cardValue);
    card = ref ? await readCard(ref.url, ref.hash).catch((e) => ({ error: e.message })) : { error: "VerifiableURI?" };
    card.value = cardValue;
  }

  // Factories: every FactorySet event since the deployment, then the current state of each.
  // In steps of 50,000 blocks: /api/rpc reads logs over at most 100,000 blocks at a time.
  const logs = [];
  const latest = await st.provider.getBlockNumber();
  for (let from = Number(CONFIG.deployBlock || 0); from <= latest; from += 50000) {
    logs.push(...(await v.queryFilter(v.filters.FactorySet(), from, Math.min(from + 49999, latest))));
  }
  const seen = [...new Set([getAddress(CONFIG.factory), ...logs.map((l) => getAddress(l.args.factory))])];
  const factories = await Promise.all(seen.map(async (a) => ({ address: a, enabled: await v.isFactory(a) })));

  let lsp12Listed = null;
  if (st.isProfile) lsp12Listed = (await new Contract(st.account, UP_ABI, st.provider).getData(L.lsp12MapKey(CONFIG.vehicleRegistry))) !== "0x";

  st.data = { registers, vehiclesOwner: getAddress(vehiclesOwner), arbiter, vehicleCount: Number(vehicleCount), factories, lsp12Listed, card };
  render();
}

// ------------------------------------------------------------------------------------------------
// Collection card (LSP4Metadata on ChainIntegrate's IPFS node)
// ------------------------------------------------------------------------------------------------

async function ipfsBytes(url) {
  const cid = L.ipfsCid(url);
  if (!cid) throw new Error(`not an ipfs:// address: ${String(url).slice(0, 80)}`);
  const res = await fetch(GATEWAY + cid, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`IPFS ${res.status} (${cid.slice(0, 12)}…)`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Reads and checks a card: the JSON (against `expectedHash` when given) and each image against its hash. */
async function readCard(url, expectedHash) {
  const bytes = await ipfsBytes(url);
  const hash = keccak256(bytes);
  if (expectedHash && hash !== expectedHash.toLowerCase()) throw new Error("the file's hash does not match");
  let meta;
  try { meta = JSON.parse(new TextDecoder().decode(bytes)).LSP4Metadata; } catch { throw new Error("not JSON"); }
  if (!meta || typeof meta !== "object") throw new Error("no LSP4Metadata");
  const sizes = (list) => (Array.isArray(list) ? list.filter((im) => im && typeof im === "object") : []);
  const groups = [["icon", sizes(meta.icon)], ["cover", sizes(Array.isArray(meta.images) ? meta.images[0] : null)]];
  const out = { url, hash, bytes, description: typeof meta.description === "string" ? meta.description : "", sizes: [] };
  // Every size of each picture is checked against its hash; the first (the largest) is shown.
  for (const [k, list] of groups) {
    for (const im of list) {
      const data = await ipfsBytes(im.url);
      const want = im.verification && im.verification.data;
      if (!want || keccak256(data) !== String(want).toLowerCase()) throw new Error(`${k}: the image's hash does not match`);
      out.sizes.push(`${k} ${Number(im.width) || "?"}×${Number(im.height) || "?"}`);
    }
    if (list.length) out[k] = GATEWAY + L.ipfsCid(list[0].url);
  }
  return out;
}

async function checkCard() {
  const url = st.cardInput.trim();
  st.cardNew = null;
  st.msg = null;
  try {
    const card = await readCard(url);
    st.cardNew = { url, card, value: L.encodeVerifiableUri(url, card.bytes) };
    render();
  } catch (e) {
    say(t().cardBad(e.message));
  }
}

function publishCard() {
  const n = st.cardNew;
  if (!n) return;
  if (st.data.card && st.data.card.value && st.data.card.value.toLowerCase() === n.value.toLowerCase()) return say(t().cardSame, "ok");
  const data = new Interface(VEHICLES_ABI).encodeFunctionData("setData", [L.LSP4_METADATA_KEY, n.value]);
  return act(async () => { await send(CONFIG.vehicleRegistry, data); st.cardNew = null; st.cardInput = ""; }, t().cardDone);
}

function viewCard(c) {
  return h("div", { class: "card" },
    c.icon ? h("img", { src: c.icon, alt: "", class: "card-icon", width: "64", height: "64" }) : null,
    h("div", { class: "card-body" },
      c.cover ? h("img", { src: c.cover, alt: "", class: "card-cover" }) : null,
      h("p", {}, c.description || "—"),
      c.sizes && c.sizes.length ? h("p", { class: "dim small" }, c.sizes.join(" · ")) : null,
      h("p", { class: "dim small mono" }, c.url)));
}

/** Sends a transaction from ChainIntegrate's UP through its wallet and waits for it. */
async function send(to, data) {
  st.busy = t().confirmWallet;
  render();
  const hash = await st.wallet.provider.request({ method: "eth_sendTransaction", params: [{ from: st.account, to, data, value: "0x0" }] });
  st.busy = t().waiting;
  render();
  let receipt = null;
  for (let i = 0; i < 120 && !receipt; i++) {
    receipt = await st.provider.getTransactionReceipt(hash).catch(() => null);
    if (!receipt) await new Promise((r) => setTimeout(r, 2500));
  }
  if (!receipt) throw new Error("no receipt yet for " + hash);
  if (receipt.status !== 1) throw new Error(t().reverted);
  return receipt;
}

async function act(fn, okText) {
  st.msg = null;
  try {
    await fn();
    st.busy = null;
    st.msg = { text: okText || t().done, cls: "ok" };
    await load();
  } catch (e) {
    say(errText(e));
  }
}

// ------------------------------------------------------------------------------------------------
// Operations
// ------------------------------------------------------------------------------------------------

async function createRegister() {
  const tx = t();
  const f = st.form;
  const name = f.name.trim();
  const symbol = f.symbol.trim();
  const until = L.endOfDay(f.until);
  if (!name) return say(tx.badName);
  if (!/^[A-Z0-9]{3,8}$/.test(symbol)) return say(tx.badSymbol);
  if (!isAddress(f.owner.trim())) return say(tx.badOwner);
  if (!until || until <= now()) return say(tx.badDate);
  const owner = getAddress(f.owner.trim());
  st.msg = null;
  try {
    const isProfile = (await st.provider.getCode(owner)) !== "0x" && (await new Contract(owner, UP_ABI, st.provider).supportsInterface(L.INTERFACE_LSP0).catch(() => false));
    if (!isProfile) return say(tx.ownerNotProfile);
    const salt = hexlify(randomBytes(32));
    const address = await factory().predictRegistryAddress(salt);
    const data = new Interface(FACTORY_ABI).encodeFunctionData("createRegistry", [salt, owner, Number(f.role), name, symbol, until]);
    const receipt = await send(CONFIG.factory, data);
    st.result = { address, name, block: receipt.blockNumber };
    st.form = { ...st.form, name: "", symbol: "", owner: "" };
    st.busy = null;
    st.msg = { text: tx.created(name), cls: "ok" };
    await load();
  } catch (e) {
    say(errText(e));
  }
}

function setUntil(reg, until) {
  if (!until) return say(t().badDate);
  const data = new Interface(FACTORY_ABI).encodeFunctionData("setActiveUntil", [reg.address, until]);
  return act(() => send(CONFIG.factory, data));
}

function endNow(reg) {
  if (!window.confirm(t().confirmEnd(reg.name || reg.address))) return;
  return setUntil(reg, now());
}

function setArbiter() {
  const a = st.arbiterInput.trim();
  if (!isAddress(a)) return say(t().badArbiter);
  const data = new Interface(VEHICLES_ABI).encodeFunctionData("setArbiter", [getAddress(a)]);
  return act(async () => { await send(CONFIG.vehicleRegistry, data); st.arbiterInput = ""; }, t().arbiterSet);
}

async function addFactory() {
  const a = st.factoryInput.trim();
  if (!isAddress(a)) return say(t().badFactory);
  const addr = getAddress(a);
  try {
    const f = new Contract(addr, FACTORY_ABI, st.provider);
    const [, linked] = await Promise.all([f.VERSION(), f.vehicleRegistry()]);
    if (getAddress(linked) !== getAddress(CONFIG.vehicleRegistry)) return say(t().badFactory);
  } catch {
    return say(t().badFactory);
  }
  const data = new Interface(VEHICLES_ABI).encodeFunctionData("setFactory", [addr, true]);
  return act(async () => { await send(CONFIG.vehicleRegistry, data); st.factoryInput = ""; }, t().factorySet);
}

function removeFactory(addr) {
  if (!window.confirm(t().confirmRemove(addr))) return;
  const data = new Interface(VEHICLES_ABI).encodeFunctionData("setFactory", [addr, false]);
  return act(() => send(CONFIG.vehicleRegistry, data), t().factorySet);
}

async function addLsp12() {
  return act(async () => {
    const up = new Contract(st.account, UP_ABI, st.provider);
    const { keys, values } = L.lsp12Append(await up.getData(L.LSP12_ARRAY_KEY), CONFIG.vehicleRegistry);
    await send(st.account, new Interface(UP_ABI).encodeFunctionData("setDataBatch", [keys, values]));
  }, t().lsp12Done);
}

// ------------------------------------------------------------------------------------------------
// Views
// ------------------------------------------------------------------------------------------------

function viewConnect() {
  const tx = t();
  if (st.wallets.length > 1 && !st.wallet) {
    return h("section", { class: "panel narrow" }, h("h2", {}, tx.chooseWallet), st.wallets.map((w) => btn(w.info.name, () => connect(w), "ghost wide")),
      h("p", { class: "hint" }, tx.walletHint), btn(tx.connect, start, "small ghost"));
  }
  return h("section", { class: "hero" }, h("h1", {}, tx.title), h("p", { class: "dim" }, tx.tagline), btn(tx.connect, start, "primary"), h("p", { class: "hint" }, tx.walletHint));
}

function viewRegisters() {
  const tx = t();
  const d = st.data;
  const rows = d.registers.map((r) => {
    const active = r.until > now();
    const key = r.address;
    if (!st.renewDate[key]) st.renewDate[key] = L.dateInput(L.plusOneYear(Math.max(now(), r.until)));
    return h("tr", {},
      h("td", {}, h("b", {}, r.name || "—"), h("div", { class: "small" }, link(r.address, short(r.address)))),
      h("td", {}, (L.ROLES[r.role] || {})[st.lang] || String(r.role)),
      h("td", {}, link(r.owner, short(r.owner))),
      h("td", {}, fmtDate(r.until), " ", h("span", { class: "tag " + (active ? "ok" : "off") }, active ? tx.active : tx.ended)),
      h("td", { class: "num" }, String(r.records)),
      h("td", { class: "actions" },
        btn(tx.plusYear, () => setUntil(r, L.plusOneYear(Math.max(now(), r.until))), "small"),
        h("input", { type: "date", value: st.renewDate[key], oninput: (e) => { st.renewDate[key] = e.target.value; } }),
        btn(tx.setDate, () => setUntil(r, L.endOfDay(st.renewDate[key])), "small ghost"),
        active ? btn(tx.endNow, () => endNow(r), "small danger") : null));
  });
  return h("section", { class: "panel" },
    h("div", { class: "panel-head" }, h("h2", {}, tx.registers), btn(tx.refresh, () => act(async () => {}), "small ghost")),
    h("p", { class: "dim small" }, "Factory: ", link(CONFIG.factory)),
    d.registers.length
      ? h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, [tx.colName, tx.colRole, tx.colOwner, tx.colUntil, tx.colRecords, tx.renew].map((c) => h("th", {}, c)))),
          h("tbody", {}, rows)))
      : h("p", { class: "dim" }, tx.none));
}

function viewForm() {
  const tx = t();
  const f = st.form;
  const field = (key, attrs = {}, transform = (v) => v) =>
    h("input", { ...attrs, value: f[key], oninput: (e) => { e.target.value = transform(e.target.value); f[key] = e.target.value; } });
  const roleSelect = h("select", { onchange: (e) => { f.role = e.target.value; } },
    Object.entries(L.ROLES).map(([k, v]) => h("option", { value: k, selected: f.role === k ? true : null }, v[st.lang])));
  return h("section", { class: "panel" },
    h("h2", {}, tx.newRegister),
    h("div", { class: "grid2" },
      h("label", {}, tx.company, field("name", { type: "text" })),
      h("label", {}, tx.symbol, field("symbol", { type: "text", maxlength: "8" }, (v) => v.toUpperCase())),
      h("label", {}, tx.role, roleSelect),
      h("label", {}, tx.until, field("until", { type: "date" }))),
    h("label", {}, tx.owner, field("owner", { type: "text", placeholder: "0x…", spellcheck: "false", autocomplete: "off" }), h("span", { class: "hint" }, tx.ownerHint)),
    btn(tx.create, createRegister, "primary"));
}

function viewResult() {
  const tx = t();
  const r = st.result;
  return h("section", { class: "panel done" },
    h("h2", {}, tx.created(r.name)),
    h("p", {}, `${tx.address}: `, link(r.address)),
    h("p", { class: "dim small" }, `${tx.block} ${r.block}`),
    h("p", {}, tx.nextBusiness));
}

function viewVehicles() {
  const tx = t();
  const d = st.data;
  return h("section", { class: "panel" },
    h("h2", {}, tx.vehicles),
    h("p", { class: "dim small" }, link(CONFIG.vehicleRegistry), " · ", tx.vehiclesCount(d.vehicleCount)),
    d.vehiclesOwner !== st.account ? h("p", { class: "warn" }, tx.vehiclesOtherOwner(d.vehiclesOwner)) : null,

    h("h3", {}, tx.arbiter),
    h("p", {}, /^0x0+$/.test(d.arbiter) ? h("span", { class: "dim" }, tx.noArbiter) : link(d.arbiter)),
    h("div", { class: "inline" },
      h("input", { type: "text", placeholder: tx.arbiterNew, value: st.arbiterInput, spellcheck: "false", oninput: (e) => { st.arbiterInput = e.target.value; } }),
      btn(tx.setArbiter, setArbiter, "small")),

    h("h3", {}, tx.factories),
    h("ul", { class: "list" }, d.factories.map((f) => h("li", {},
      link(f.address, short(f.address)), " ",
      f.address === getAddress(CONFIG.factory) ? h("span", { class: "tag" }, tx.factoryCurrent) : null, " ",
      h("span", { class: "tag " + (f.enabled ? "ok" : "off") }, f.enabled ? "on" : "off"), " ",
      f.enabled ? btn(tx.removeFactory, () => removeFactory(f.address), "small danger") : null))),
    h("div", { class: "inline" },
      h("input", { type: "text", placeholder: tx.factoryNew, value: st.factoryInput, spellcheck: "false", oninput: (e) => { st.factoryInput = e.target.value; } }),
      btn(tx.addFactory, addFactory, "small")),

    h("h3", {}, tx.lsp12),
    !st.isProfile
      ? h("p", { class: "dim" }, tx.lsp12NotUp)
      : d.lsp12Listed
        ? h("p", { class: "okline" }, tx.lsp12Listed)
        : h("div", {}, h("p", { class: "warn" }, tx.lsp12Missing), btn(tx.lsp12Add, addLsp12, "small")),

    h("h3", {}, tx.card),
    !d.card ? h("p", { class: "dim" }, tx.cardNone) : d.card.error ? h("p", { class: "warn" }, tx.cardBroken(d.card.error)) : viewCard(d.card),
    h("div", { class: "inline" },
      h("input", { type: "text", placeholder: tx.cardInput, value: st.cardInput, spellcheck: "false", oninput: (e) => { st.cardInput = e.target.value; st.cardNew = null; } }),
      btn(tx.cardCheck, checkCard, "small ghost")),
    st.cardNew ? h("div", { class: "preview" }, h("p", { class: "okline small" }, tx.cardPreview), viewCard(st.cardNew.card), btn(tx.cardPublish, publishCard, "small")) : null);
}

function render() {
  const tx = t();
  document.documentElement.lang = st.lang;
  document.title = tx.title;
  const main = !st.account || !st.data ? [viewConnect()] : [st.result ? viewResult() : null, viewRegisters(), viewForm(), viewVehicles()];
  document.getElementById("app").replaceChildren(
    ...[
      h("header", { class: "top" },
        h("div", { class: "brand" }, h("span", { class: "logo" }, "Car", h("b", {}, "Trace")), h("span", { class: "dim" }, " · operator")),
        h("div", { class: "top-actions" }, st.account ? h("span", { class: "who mono" }, short(st.account)) : null,
          btn(tx.lang, () => { st.lang = st.lang === "it" ? "en" : "it"; st.msg = null; try { localStorage.setItem("cartrace.ops.lang", st.lang); } catch { /* private mode */ } render(); }, "ghost small"))),
      st.msg ? h("div", { class: "msg " + st.msg.cls, role: "status" }, st.msg.text) : null,
      h("main", {}, main),
      st.busy ? h("div", { class: "busy", role: "status" }, h("span", { class: "spin" }), st.busy) : null,
    ].filter(Boolean)
  );
}

window.addEventListener("DOMContentLoaded", render);
