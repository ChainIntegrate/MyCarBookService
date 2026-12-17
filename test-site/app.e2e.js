// Browser test of the owners' space (/app/) against a local Hardhat node: node test-site/app.e2e.js
// (after `npx hardhat compile`; it starts its own node on port 8546).
//
// The real /api/ (api/lib/app.js) behind the same server as the page, a stand-in for the account service (this
// profile is a ChainIntegrate Account) and for ChainIntegrate's file archive and gateway. The ChainIntegrate Account
// is a stand-in announced with EIP-6963: it signs the sign-in with the test profile's key and sends the profile's
// calls (Hardhat impersonation), as the account service's relay does. Screenshots go to $SHOTS (default test-site/out).
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");
const { ethers } = require("ethers");
const { buildApp } = require("../scripts/lib-build-operator");
const { createApp } = require("../api/lib/app");
const { createChain } = require("../api/lib/chain");

const ROOT = path.join(__dirname, "..");
const RPC = "http://127.0.0.1:8546";
const SHOTS = process.env.SHOTS || path.join(__dirname, "out");
const ADMIN_PERMS = 0x7f3f06n;
const VIN = "1M8GDM9AXKP042788";
const PASSWORD = "la mia password del libretto";
const artifact = (dir, name) => require(path.join(ROOT, "artifacts", "contracts", dir, `${name}.sol`, `${name}.json`));

let checks = 0;
function assert(cond, msg) {
  if (!cond) throw new Error("FAILED: " + msg);
  checks++;
  console.log("  ok  " + msg);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const node = spawn(process.execPath, [require.resolve("hardhat/internal/cli/cli"), "node", "--port", "8546"], { cwd: ROOT, stdio: "ignore" });
  let browser, server;
  try {
    const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: true });
    for (let i = 0; ; i++) { try { await provider.getBlockNumber(); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); } }
    const deployer = await provider.getSigner(0);
    const deploy = async (dir, name, args) => { const a = artifact(dir, name); const c = await new ethers.ContractFactory(a.abi, a.bytecode, deployer).deploy(...args); await c.waitForDeployment(); return c; };

    const ownerKey = ethers.Wallet.createRandom();
    const ownerUp = await deploy("test", "MockUniversalProfile", [[ownerKey.address], [ADMIN_PERMS]]);
    const upAddr = await ownerUp.getAddress();
    await provider.send("hardhat_setBalance", [upAddr, "0x56BC75E2D63100000"]);
    const factory = await deploy("service", "ServiceRegistryFactory", [await deployer.getAddress()]);
    const deployBlock = await provider.getBlockNumber();
    const vehicles = await deploy("service", "VehicleRegistry", ["MyCarBook Vehicles", "MCBV", await deployer.getAddress(), await factory.getAddress()]);
    await (await factory.setVehicleRegistry(await vehicles.getAddress())).wait();
    const vehiclesAddr = await vehicles.getAddress();

    // The site: the built page, /api/ and a stand-in gateway, on one origin.
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-app-"));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cartrace-app-data-"));
    fs.mkdirSync(path.join(out, "assets"), { recursive: true });
    for (const f of ["app.css", "favicon.svg"]) fs.copyFileSync(path.join(ROOT, "site", "www", "assets", f), path.join(out, "assets", f));
    const files = new Map();
    let api = null;
    const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    server = http.createServer((req, res) => {
      if (req.url.startsWith("/api/")) return api.handler(req, res);
      const m = /^\/ipfs\/([A-Za-z0-9]+)$/.exec(req.url);
      if (m) { const f = files.get(m[1]); res.writeHead(f ? 200 : 404); return res.end(f || ""); }
      let file = path.join(out, decodeURIComponent(req.url.split("?")[0]));
      if (req.url.startsWith("/app")) file = path.join(out, "app", "index.html");
      if (!file.startsWith(out) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "content-security-policy": csp });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://localhost:${server.address().port}`;
    api = createApp({
      config: { chainId: 31337, origin, domain: new URL(origin).host, rpc: RPC, vinKey: Buffer.alloc(32, 9), sessionKey: "k".repeat(40), dataDir,
        limits: { perIpPerMinute: 10000, rpcPerIpPerMinute: 10000, carLimit: 10, vehicleIdPerDay: { owner: 20, business: 50 }, uploadsPerDay: { owner: 100, business: 100, operator: 100 }, uploadBytesPerDay: { owner: 1e8, business: 1e8, operator: 1e8 } } },
      chain: createChain({ provider, factory: await factory.getAddress(), vehicleRegistry: await vehicles.getAddress() }),
      isAccount: async (a) => ethers.getAddress(a) === upAddr,
      ipfsAdd: async (bytes) => { const cid = "Qm" + ethers.keccak256(bytes).slice(2, 46); files.set(cid, Buffer.from(bytes)); return cid; },
      ledger: { append() {} },
      log: { error: (...a) => console.log("api:", ...a) },
    });
    await buildApp({ config: { rpc: "/api/rpc", chainId: 31337, vehicleRegistry: await vehicles.getAddress(), deployBlock, ipfsGateway: origin }, outDir: out });

    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "it-IT" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/status of 40[14]/.test(m.text())) errors.push(m.text()); });
    const sent = [];
    await page.exposeFunction("__account", async (method, params) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [upAddr];
      if (method === "eth_chainId") return "0x7a69";
      if (method === "personal_sign") return ownerKey.signMessage(params[0]);
      if (method === "eth_sendTransaction") {
        sent.push(params[0]);
        await provider.send("hardhat_impersonateAccount", [upAddr]);
        return provider.send("eth_sendTransaction", [{ from: upAddr, to: params[0].to, data: params[0].data }]);
      }
      throw Object.assign(new Error("unsupported"), { code: 4200 });
    });
    await context.addInitScript(() => {
      const provider = { request: ({ method, params }) => window.__account(method, params) };
      window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "ci", name: "ChainIntegrate Account", icon: "", rdns: "it.chainintegrate.account" }, provider }) })));
    });

    const url = `${origin}/app/`;
    console.log("owners' space " + url);
    await page.goto(url);
    await page.getByRole("button", { name: "Entra con ChainIntegrate Account" }).click();
    await page.getByRole("heading", { name: "Crea la chiave del tuo libretto" }).waitFor();
    assert(true, "the ChainIntegrate Account signs in; a first visit asks for the logbook's key");

    await page.getByLabel("Password (almeno 10 caratteri)").fill("corta");
    await page.getByLabel("Ripeti la password").fill("corta");
    await page.getByRole("button", { name: "Crea la chiave" }).click();
    await page.getByText("La password deve avere almeno 10 caratteri.").waitFor();
    await page.getByLabel("Password (almeno 10 caratteri)").fill(PASSWORD);
    await page.getByLabel("Ripeti la password").fill(PASSWORD);
    await page.getByRole("button", { name: "Crea la chiave" }).click();
    await page.locator("h2:text('Il tuo codice di recupero'), .msg.err").first().waitFor({ timeout: 30000 });
    if (await page.locator(".msg.err").count()) throw new Error("the page says: " + (await page.locator(".msg.err").innerText()));
    const words = await page.locator("ol.words li").allInnerTexts();
    assert(words.length === 24 && words.every((w) => ethers.wordlists.it.getWordIndex(w) >= 0), "24 Italian recovery words are shown");
    await page.screenshot({ path: path.join(SHOTS, "app-words.png"), fullPage: true });
    const asks = page.locator("form label");
    const n = await asks.count();
    for (let i = 0; i < n; i++) {
      const k = Number((await asks.nth(i).innerText()).match(/numero (\d+)/)[1]);
      await asks.nth(i).locator("input").fill(i === 0 ? "sbagliata" : words[k - 1]);
    }
    await page.getByRole("button", { name: "Le ho scritte, continua" }).click();
    await page.getByText("Una delle parole non corrisponde").waitFor();
    const k0 = Number((await asks.nth(0).innerText()).match(/numero (\d+)/)[1]);
    assert((await asks.nth(1).locator("input").inputValue()) !== "", "after a message, what was typed in the form stays");
    await asks.nth(0).locator("input").fill(words[k0 - 1]);
    await page.getByRole("button", { name: "Le ho scritte, continua" }).click();
    try { await page.locator("p.empty, .msg.err").first().waitFor({ timeout: 30000 }); } catch (e) { throw new Error("stuck on: " + (await page.locator("#app").evaluate((el) => el.innerHTML)).slice(0, 700) + " | errors: " + errors.join(" | ")); }
    if (await page.locator(".msg.err").count()) throw new Error("the page says: " + (await page.locator(".msg.err").innerText()));
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", upAddr.toLowerCase() + ".json"), "utf8"));
    assert(stored.versions.length === 1 && !JSON.stringify(stored).includes(PASSWORD) && !words.some((w) => JSON.stringify(stored).includes(` ${w} `)), "the key is stored on the server, encrypted, without the password or the words");

    // A car.
    await page.getByRole("button", { name: "Aggiungi un'auto" }).click();
    await page.getByLabel(/Numero di telaio/).fill("ABC");
    await page.getByLabel("Marca").fill("Fiat");
    await page.getByLabel("Modello").fill("Panda");
    await page.getByLabel("Anno di immatricolazione").fill("2021");
    await page.getByLabel("Chilometri attuali").fill("12000");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByText("Il telaio deve avere 17 caratteri").waitFor();
    await page.getByLabel(/Numero di telaio/).fill(VIN.toLowerCase());
    await page.getByLabel(/Targa/).fill("ab123cd");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByText("Fatto: è nel libretto.").waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor();
    assert(sent.length === 2 && sent.every((x) => ethers.getAddress(x.to) === vehiclesAddr), "adding a car sends two operations of the account: the car, its starting mileage");
    assert(Number(await vehicles.balanceOf(upAddr)) === 1, "the car is in the account");
    const all = [...files.values()].map((b) => b.toString("utf8")).join("\n");
    assert(!all.includes("Panda") && !all.includes(VIN) && !all.includes("AB123CD") && !all.includes("12000"), "nothing stored in the archive is in clear: make, VIN, plate, mileage");
    await page.screenshot({ path: path.join(SHOTS, "app-cars.png"), fullPage: true });

    // Its story.
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.getByText("Inizio del libretto").waitFor();
    assert(await page.getByText(VIN).isVisible() && await page.getByText("AB123CD").isVisible(), "the car's details open with the owner's key: VIN and plate");
    assert(await page.getByText("✓ Chilometri sigillati e verificati").isVisible(), "the starting mileage's seal matches the public record");
    await page.getByRole("button", { name: "Nuova voce" }).click();
    await page.getByLabel("Tipo").selectOption("fuel");
    await page.getByLabel("Chilometri", { exact: true }).fill("12650");
    await page.getByLabel(/Spesa/).fill("58,40");
    await page.getByLabel(/Note/).fill("Pieno prima del viaggio");
    await page.getByRole("button", { name: "Salva la voce" }).click();
    try { await page.getByText("Pieno prima del viaggio").waitFor({ timeout: 60000 }); } catch (e) { throw new Error("stuck on: " + (await page.locator("#app").innerText()).replace(/\s+/g, " ").slice(0, 500) + " | errors: " + errors.join(" | ")); }
    assert(await page.getByText("€ 58.40").isVisible() && (await page.getByText("✓ Chilometri sigillati e verificati").count()) === 2, "a new entry: kind, cost, note, its mileage sealed");
    // A reading lower than an earlier one is flagged.
    await page.getByRole("button", { name: "Nuova voce" }).click();
    assert((await page.getByLabel(/Note/).inputValue()) === "" && (await page.getByLabel(/Spesa/).inputValue()) === "", "after a save, the next entry's form starts empty");
    await page.getByLabel("Chilometri", { exact: true }).fill("9000");
    await page.getByRole("button", { name: "Salva la voce" }).click();
    await page.getByText(/Attenzione: 9\.?000 km dopo 12\.650 km/).waitFor({ timeout: 60000 });
    assert(true, "a mileage lower than the one before is flagged");
    await page.screenshot({ path: path.join(SHOTS, "app-car.png"), fullPage: true });

    // Coming back: the session stays, the key asks for the password.
    await page.goto(url);
    await page.getByRole("heading", { name: "Apri il tuo libretto" }).waitFor();
    await page.getByLabel("Password").fill("password sbagliata");
    await page.getByRole("button", { name: "Apri", exact: true }).click();
    await page.getByText("Password non corretta.").waitFor({ timeout: 30000 });
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Apri", exact: true }).click();
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 30000 });
    assert(true, "back later: the session stays, the password opens the logbook (a wrong one is refused)");

    // A lost password: the 24 words and a new one.
    await page.goto(url);
    await page.getByRole("button", { name: "Ho perso la password" }).click();
    await page.getByLabel("Le 24 parole").fill(words.join(" ").toUpperCase());
    await page.getByLabel(/Nuova password/).fill("una nuova password lunga");
    await page.getByRole("button", { name: "Apri e cambia password" }).click();
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 60000 });
    const after = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", upAddr.toLowerCase() + ".json"), "utf8"));
    assert(after.versions.length === 2 && after.versions[1].record.publicKey === after.versions[0].record.publicKey, "the recovery code opens the logbook and sets a new password (same key, a new version kept)");
    await page.goto(url);
    await page.getByLabel("Password").fill("una nuova password lunga");
    await page.getByRole("button", { name: "Apri", exact: true }).click();
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 30000 });
    assert(true, "the new password opens it");

    // English, and no page scrolling sideways on the phone.
    await page.getByRole("button", { name: "English" }).click();
    await page.getByRole("heading", { name: "My cars" }).waitFor();
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "English; no horizontal scroll on a phone");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByText("You signed out.").waitFor();
    assert(errors.length === 0, "no console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    console.log(`owners' space: all ${checks} checks passed`);
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
    node.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
