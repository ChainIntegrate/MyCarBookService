// Browser test of the operator page against a local Hardhat node: node test-site/operator.e2e.js
// (after `npx hardhat compile`; it starts its own node on port 8545).
//
// ChainIntegrate's Universal Profile is a test profile contract (contracts/test/MockProfileData.sol); the
// injected EIP-6963 wallet sends its transactions from the profile's address (Hardhat impersonation), as
// the UP extension does through the Key Manager. The page is served with the same CSP as nginx, with
// connect-src pointing at the local node. Screenshots go to $SHOTS (default: test-site/out).
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");
const { ethers } = require("ethers");
const { buildOperator } = require("../scripts/lib-build-operator");
const L = require("../site/ops/lsp");

const ROOT = path.join(__dirname, "..");
const RPC = "http://127.0.0.1:8545";
const SHOTS = process.env.SHOTS || path.join(__dirname, "out");
const artifact = (dir, name) => require(path.join(ROOT, "artifacts", "contracts", dir, `${name}.sol`, `${name}.json`));

function assert(cond, msg) {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("  ok  " + msg);
}

async function waitRpc(provider) {
  for (let i = 0; i < 60; i++) {
    try { await provider.getBlockNumber(); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error("hardhat node did not start");
}

async function deploy(signer, dir, name, args = []) {
  const a = artifact(dir, name);
  const c = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
  await c.waitForDeployment();
  return c;
}

// The page; under /ipfs/<cid>, a stand-in for ChainIntegrate's IPFS gateway (`ipfs`: cid → bytes); under /api/rpc, a
// stand-in for CarTrace's /api/rpc in front of the local node, with its rules: the API's header, one call per request,
// logs over at most 100,000 blocks. The CSP lets the page reach its own site only, as on the server.
function serve(dir, ipfs, rpcLog) {
  const csp = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
  const server = http.createServer((req, res) => {
    if (req.url === "/api/rpc") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString() || "null");
        const bad = req.method !== "POST" || req.headers["x-cartrace"] !== "1" || !body || Array.isArray(body) ||
          (body.method === "eth_getLogs" && !(body.params[0].address && BigInt(body.params[0].toBlock) - BigInt(body.params[0].fromBlock) <= 100000n));
        rpcLog.push(bad ? "REFUSED " + JSON.stringify(body).slice(0, 80) : body.method);
        if (bad) { res.writeHead(400, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: "not_allowed" })); }
        const up = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(await up.text());
      });
      return;
    }
    const m = /^\/ipfs\/([A-Za-z0-9]+)$/.exec(req.url);
    if (m) {
      if (!ipfs.has(m[1])) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      return res.end(ipfs.get(m[1]));
    }
    const file = path.join(dir, path.normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Content-Security-Policy": csp });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server)));
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const node = spawn(process.execPath, [require.resolve("hardhat/internal/cli/cli"), "node", "--port", "8545"], { cwd: ROOT, stdio: "ignore" });
  let browser, server;
  try {
    const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: true });
    await waitRpc(provider);
    const deployer = await provider.getSigner(0);

    // The contracts as on mainnet: owned by ChainIntegrate's profile once set up.
    const up = await deploy(deployer, "test", "MockProfileData");
    const business = await deploy(deployer, "test", "MockProfileData");
    const upAddr = await up.getAddress();
    const factory = await deploy(deployer, "service", "ServiceRegistryFactory", [await deployer.getAddress()]);
    const deployBlock = await provider.getBlockNumber();
    const vehicles = await deploy(deployer, "service", "VehicleRegistry", ["MyCarBook Vehicles", "MCBV", await deployer.getAddress(), await factory.getAddress()]);
    await (await factory.setVehicleRegistry(await vehicles.getAddress())).wait();
    const spare = await deploy(deployer, "service", "ServiceRegistryFactory", [await deployer.getAddress()]);
    await (await spare.setVehicleRegistry(await vehicles.getAddress())).wait();
    await (await vehicles.transferOwnership(upAddr)).wait();
    await (await factory.transferOwnership(upAddr)).wait();
    await provider.send("hardhat_setBalance", [upAddr, "0x56BC75E2D63100000"]);

    const config = { rpc: RPC, chainId: 31337, factory: await factory.getAddress(), vehicleRegistry: await vehicles.getAddress(), deployBlock };
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-ops-"));
    fs.mkdirSync(path.join(out, "assets"));
    fs.copyFileSync(path.join(ROOT, "site", "www", "assets", "ops.css"), path.join(out, "assets", "ops.css"));
    const ipfs = new Map();
    const rpcLog = [];
    server = await serve(out, ipfs, rpcLog);
    const origin = `http://127.0.0.1:${server.address().port}`;
    await buildOperator({ config: { ...config, rpc: "/api/rpc", ipfsGateway: origin }, outDir: out });
    const url = `${origin}/operator.html`;

    // The collection card as scripts/collection-metadata.js builds it, with stand-in CIDs.
    const fakeCid = (n) => "Qm" + String(n).repeat(44).slice(0, 44);
    const icon = fs.readFileSync(path.join(ROOT, "tools", "lsp4", "icon-512.png"));
    const cover = fs.readFileSync(path.join(ROOT, "tools", "lsp4", "cover-1200x630.png"));
    const icon256 = fs.readFileSync(path.join(ROOT, "tools", "lsp4", "icon-256.png"));
    ipfs.set(fakeCid(1), icon).set(fakeCid(2), cover).set(fakeCid(5), icon256);
    const im = (buf, cid, w, h) => ({ width: w, height: h, url: `ipfs://${cid}`, verification: { method: "keccak256(bytes)", data: ethers.keccak256(buf) } });
    const cardJson = Buffer.from(JSON.stringify({ LSP4Metadata: { description: "CarTrace test card", links: [], icon: [im(icon, fakeCid(1), 512, 512), im(icon256, fakeCid(5), 256, 256)], images: [[im(cover, fakeCid(2), 1200, 630)]], assets: [], attributes: [] } }));
    ipfs.set(fakeCid(3), cardJson);
    // The second size of the icon does not match its hash.
    const badJson = Buffer.from(JSON.stringify({ LSP4Metadata: { description: "bad", icon: [im(icon, fakeCid(1), 512, 512), { ...im(icon256, fakeCid(5), 256, 256), verification: { method: "keccak256(bytes)", data: ethers.ZeroHash } }] } }));
    ipfs.set(fakeCid(4), badJson);

    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("dialog", (d) => d.accept());

    let account = upAddr;
    await page.exposeFunction("__walletRpc", async (method, params) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method === "eth_chainId") return "0x7a69";
      if (method === "eth_sendTransaction") {
        const tx = params[0];
        await provider.send("hardhat_impersonateAccount", [tx.from]);
        return provider.send("eth_sendTransaction", [{ from: tx.from, to: tx.to, data: tx.data, value: tx.value }]);
      }
      return provider.send(method, params || []);
    });
    await page.addInitScript(() => {
      const provider = { request: ({ method, params }) => window.__walletRpc(method, params) };
      const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "test", name: "Test UP", icon: "", rdns: "io.test.up" }, provider }) }));
      window.addEventListener("eip6963:requestProvider", announce);
      // Another wallet that announces itself, and the UP extension seen only as window.lukso: the page must
      // offer the choice, with window.lukso among the wallets.
      const other = { request: async () => { throw Object.assign(new Error("rejected"), { code: 4001 }); } };
      window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "other", name: "Other wallet", rdns: "io.other" }, provider: other } })));
      window.lukso = { request: ({ method, params }) => window.__walletRpc(method, params) };
      window.ethereum = provider; // the same provider as the announced one: listed once
      // The ChainIntegrate Account announces itself too: the page must leave it out.
      window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "ci", name: "ChainIntegrate Account", rdns: "it.chainintegrate.account" }, provider } })));
    });

    console.log("operator page " + url);

    // Somebody else: refused.
    account = await deployer.getAddress();
    await page.goto(url);
    await page.getByRole("button", { name: /Collega/ }).click();
    await page.getByRole("heading", { name: "Scegli il wallet" }).waitFor();
    assert(await page.getByText(/Il tuo wallet non compare\?/).isVisible(), "the choice explains how to enable a wallet that asks for the site first");
    const names = (await page.locator("section.panel button").allInnerTexts()).filter((n) => !/Collega/.test(n));
    assert(names.length === 3 && names.includes("Universal Profile (window.lukso)") && !names.some((n) => /ChainIntegrate/.test(n)),
      "the choice lists the announced wallets and window.lukso, once each, without the ChainIntegrate Account: " + names.join(", "));
    await page.screenshot({ path: path.join(SHOTS, "operator-choose.png") });
    await page.getByRole("button", { name: "Test UP" }).click();
    await page.getByText("Accesso riservato").waitFor();
    assert(true, "an account other than the owner is refused");

    // ChainIntegrate's profile.
    account = upAddr;
    await page.goto(url);
    await page.getByRole("button", { name: /Collega/ }).click();
    await page.getByRole("button", { name: "Universal Profile (window.lukso)" }).click();
    await page.getByText("Nessun registro.").waitFor();
    assert(true, "the owner connects (the ChainIntegrate Account is skipped) and sees no registers");
    await page.screenshot({ path: path.join(SHOTS, "operator-empty.png"), fullPage: true });

    // Create a register.
    const form = page.locator("section", { has: page.getByRole("heading", { name: "Nuovo registro" }) });
    await form.getByLabel("Nome dell'azienda").fill("Officina Rossi");
    await form.getByLabel(/Sigla/).fill("rossi1");
    await form.getByLabel("Ruolo").selectOption("1");
    await form.getByLabel(/Account ChainIntegrate/).fill(await deployer.getAddress());
    await form.getByRole("button", { name: "Crea il registro" }).click();
    await page.getByText("L'indirizzo del titolare non è una Universal Profile.").waitFor();
    assert(true, "an owner that is not a profile is refused before signing");
    await form.getByLabel(/Account ChainIntegrate/).fill(await business.getAddress());
    await form.getByRole("button", { name: "Crea il registro" }).click();
    await page.getByRole("heading", { name: 'Registro di "Officina Rossi" creato.' }).waitFor();
    const regs = await factory.registries(0, 1);
    assert(regs.length === 1 && (await factory.roleOf(regs[0])) === 1n, "the register is created with role Workshop");
    const regAddr = regs[0];
    assert(await page.getByText(regAddr).first().isVisible(), "the page shows the predicted address");
    const reg = new ethers.Contract(regAddr, ["function owner() view returns (address)", "function getData(bytes32) view returns (bytes)"], provider);
    assert((await reg.owner()) === (await business.getAddress()), "the business owns the register");
    assert(ethers.toUtf8String(await reg.getData(ethers.id("LSP4TokenSymbol"))) === "ROSSI1", "the symbol is upper-cased");

    // Renew, set a date, end.
    const until0 = Number(await factory.activeUntil(regAddr));
    await page.getByRole("button", { name: "+1 anno" }).click();
    await page.getByText("Fatto.").waitFor();
    const until1 = Number(await factory.activeUntil(regAddr));
    assert(L.dateInput(until1) === L.dateInput(L.plusOneYear(until0)), "+1 year moves the end date by one year");
    await page.locator("td.actions input[type=date]").fill("2031-03-15");
    await page.getByRole("button", { name: "Imposta data" }).click();
    await page.getByText("Fatto.").waitFor();
    assert(Number(await factory.activeUntil(regAddr)) === L.endOfDay("2031-03-15"), "a chosen date is set to the end of that day");
    await page.getByRole("button", { name: "Chiudi ora" }).click();
    await page.locator("span.tag.off", { hasText: "scaduto" }).waitFor();
    assert(Number(await factory.activeUntil(regAddr)) <= (await provider.getBlock("latest")).timestamp, "end now closes the register");
    await page.getByRole("button", { name: "+1 anno" }).click();
    await page.locator("span.tag.ok", { hasText: "attivo" }).waitFor();

    // Arbiter.
    const arbiter = ethers.Wallet.createRandom().address;
    await page.getByPlaceholder("Nuovo arbitro (0x…)").fill("0x1234");
    await page.getByRole("button", { name: "Nomina arbitro" }).click();
    await page.getByText("Indirizzo dell'arbitro non valido.").waitFor();
    await page.getByPlaceholder("Nuovo arbitro (0x…)").fill(arbiter);
    await page.getByRole("button", { name: "Nomina arbitro" }).click();
    await page.getByText("Arbitro nominato.").waitFor();
    assert((await vehicles.arbiter()) === arbiter, "the arbiter is named");

    // Factories.
    await page.getByPlaceholder("Nuova factory (0x…)").fill(await business.getAddress());
    await page.getByRole("button", { name: "Abilita factory" }).click();
    await page.getByText(/Non è una factory di CarTrace/).waitFor();
    assert(true, "a contract that is not a factory is refused before signing");
    await page.getByPlaceholder("Nuova factory (0x…)").fill(await spare.getAddress());
    await page.getByRole("button", { name: "Abilita factory" }).click();
    await page.getByText("Factory aggiornata.").waitFor();
    assert(await vehicles.isFactory(await spare.getAddress()), "a second factory is enabled");
    assert((await page.locator("ul.list li").count()) === 2, "both factories are listed (from the events)");
    await page.locator("ul.list li", { hasText: (await spare.getAddress()).slice(0, 8) }).getByRole("button", { name: "Disabilita" }).click();
    await page.locator("ul.list li", { hasText: (await spare.getAddress()).slice(0, 8) }).locator("span.tag.off").waitFor();
    assert(!(await vehicles.isFactory(await spare.getAddress())), "the second factory is disabled");

    // LSP12IssuedAssets.
    await page.getByText("non è ancora tra gli asset emessi").waitFor();
    await page.getByRole("button", { name: "Aggiungi agli asset emessi" }).click();
    await page.getByText("Aggiunto agli asset emessi.").waitFor();
    const upData = new ethers.Contract(upAddr, ["function getData(bytes32) view returns (bytes)"], provider);
    assert((await upData.getData(L.LSP12_ARRAY_KEY)) === "0x00000000000000000000000000000001", "LSP12IssuedAssets[] has one entry");
    assert(ethers.getAddress(await upData.getData("0x7c8c3416d6cda87cd42c71ea1843df2800000000000000000000000000000000")) === config.vehicleRegistry, "the entry is the vehicle registry");
    assert(await page.getByText("è già tra gli asset emessi").isVisible(), "the page shows it as listed");

    // Collection card.
    await page.getByText("Nessuna scheda").waitFor();
    const cardInput = page.getByPlaceholder(/Nuova scheda/);
    await cardInput.fill(`ipfs://${fakeCid(4)}`);
    await page.getByRole("button", { name: "Verifica" }).click();
    await page.getByText(/Scheda non valida: icon: the image's hash does not match/).waitFor();
    assert(true, "a card whose image does not match its hash is refused");
    await cardInput.fill(`ipfs://${fakeCid(3)}`);
    await page.getByRole("button", { name: "Verifica" }).click();
    await page.getByText(/Anteprima della nuova scheda/).waitFor();
    await page.getByRole("button", { name: "Pubblica sul registro veicoli" }).click();
    await page.getByText("Scheda pubblicata.").waitFor();
    const cardValue = await new ethers.Contract(config.vehicleRegistry, ["function getData(bytes32) view returns (bytes)"], provider).getData(L.LSP4_METADATA_KEY);
    assert(cardValue === L.encodeVerifiableUri(`ipfs://${fakeCid(3)}`, cardJson), "LSP4Metadata on the vehicle registry is the card's VerifiableURI");
    assert(await page.locator("img.card-cover").first().evaluate((img) => img.complete && img.naturalWidth === 1200), "the published card shows its cover image from the gateway");
    assert(await page.getByText("CarTrace test card").isVisible(), "the published card shows its description");
    assert(await page.getByText("icon 512×512 · icon 256×256 · cover 1200×630").first().isVisible(), "the card lists every size it checked");
    await page.screenshot({ path: path.join(SHOTS, "operator-it.png"), fullPage: true });

    // English, and a phone.
    await page.getByRole("button", { name: "English" }).click();
    await page.getByRole("heading", { name: "Business registers" }).waitFor();
    assert(true, "the page switches to English");
    await page.screenshot({ path: path.join(SHOTS, "operator-en.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 0, "no horizontal page scroll on a phone");
    await page.screenshot({ path: path.join(SHOTS, "operator-phone.png"), fullPage: true });

    assert(rpcLog.length > 20 && !rpcLog.some((l) => l.startsWith("REFUSED")), `the page reads the network only through /api/rpc, within its rules (${rpcLog.length} calls)`);
    assert(errors.length === 0, "no console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    console.log("operator page: all checks passed");
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
    node.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
