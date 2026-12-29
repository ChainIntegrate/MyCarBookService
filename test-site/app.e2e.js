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

/** Opens the logbook with its password, without keeping it open on the device (unless keep). */
async function openLogbook(pg, password, keep = false) {
  await pg.getByLabel("Password", { exact: true }).fill(password);
  await pg.getByLabel(/Tieni aperto il libretto/).setChecked(keep);
  await pg.getByRole("button", { name: "Apri", exact: true }).click();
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
    // A second ChainIntegrate Account: whoever receives a car.
    const buyerKey = ethers.Wallet.createRandom();
    const buyerUp = await deploy("test", "MockUniversalProfile", [[buyerKey.address], [ADMIN_PERMS]]);
    const buyerAddr = await buyerUp.getAddress();
    const otherMario = ethers.Wallet.createRandom().address; // another account with the same name, no logbook
    await provider.send("hardhat_setBalance", [buyerAddr, "0x56BC75E2D63100000"]);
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
      isAccount: async (a) => [upAddr, buyerAddr].includes(ethers.getAddress(a)),
      ipfsAdd: async (bytes) => { const cid = "Qm" + ethers.keccak256(bytes).slice(2, 46); files.set(cid, Buffer.from(bytes)); return cid; },
      ledger: { append() {} },
      log: { error: (...a) => console.log("api:", ...a) },
      profiles: {
        search: async (q) => (/mario/i.test(q) ? [{ address: buyerAddr, name: "Mario", tag: "@Mario#" + buyerAddr.slice(2, 6).toLowerCase(), picture: null }, { address: otherMario, name: "Mario", tag: "@Mario#" + otherMario.slice(2, 6).toLowerCase(), picture: null }] : /simone/i.test(q) ? [{ address: upAddr, name: "Simone", tag: "@Simone#" + upAddr.slice(2, 6).toLowerCase(), picture: null }] : []),
        byAddress: async (a) => ({ address: a, name: a === buyerAddr ? "Mario" : "Simone", tag: (a === buyerAddr ? "@Mario#" : "@Simone#") + a.slice(2, 6).toLowerCase(), picture: null }),
      },
    });
    await buildApp({ config: { rpc: "/api/rpc", chainId: 31337, vehicleRegistry: await vehicles.getAddress(), deployBlock, ipfsGateway: origin }, outDir: out });

    browser = await chromium.launch();
    const errors = [];
    /** A browser with a ChainIntegrate Account stand-in for `up` (signing with `key`): its own context and page. */
    async function openAccount(up, key, sentList, refuse = {}) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "it-IT" });
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/status of 40[14]/.test(m.text())) errors.push(m.text()); });
      await pg.exposeFunction("__account", async (method, params) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [up];
        if (method === "eth_chainId") return "0x7a69";
        if (method === "personal_sign") return key.signMessage(params[0]);
        if (method === "eth_sendTransaction") {
          // As the account's window answers an access computer asking for an administrator's operation.
          if (refuse.adminOnce && params[0].data.startsWith(refuse.adminOnce)) { refuse.adminOnce = null; throw Object.assign(new Error("Not allowed by ChainIntegrate Account (admin_only)"), { code: 4100 }); }
          sentList.push(params[0]);
          await provider.send("hardhat_impersonateAccount", [up]);
          return provider.send("eth_sendTransaction", [{ from: up, to: params[0].to, data: params[0].data }]);
        }
        throw Object.assign(new Error("unsupported"), { code: 4200 });
      });
      await ctx.addInitScript(() => {
        // Like the real account: a page must ask eth_requestAccounts before sending (each page load starts unconnected).
        let connected = false;
        const provider = { request: async ({ method, params }) => {
          if (method === "eth_requestAccounts") connected = true;
          if (method === "eth_sendTransaction" && !connected) throw Object.assign(new Error("Connect ChainIntegrate Account to this site first (eth_requestAccounts)."), { code: 4100 });
          return window.__account(method, params).catch((e) => { throw Object.assign(new Error(e.message), { code: /admin_only/.test(e.message) ? 4100 : undefined }); });
        } };
        window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "ci", name: "ChainIntegrate Account", icon: "", rdns: "it.chainintegrate.account" }, provider }) })));
      });
      return pg;
    }
    const sent = [];
    const offerSelector = new ethers.Interface(["function offerTransfer(bytes32,address)"]).getFunction("offerTransfer").selector;
    const sellerRefuse = { adminOnce: offerSelector };
    const page = await openAccount(upAddr, ownerKey, sent, sellerRefuse);

    const url = `${origin}/app/`;
    console.log("owners' space " + url);
    await page.goto(url);
    await page.getByRole("button", { name: "Entra con ChainIntegrate Account" }).click();
    await page.getByRole("heading", { name: "Crea la chiave del tuo libretto" }).waitFor();
    assert(true, "the ChainIntegrate Account signs in; a first visit asks for the logbook's key");

    await page.getByLabel("Password (almeno 10 caratteri)").fill("corta");
    const first = page.getByLabel("Password (almeno 10 caratteri)");
    await page.getByRole("button", { name: "Mostra la password" }).first().click();
    assert(await first.getAttribute("type") === "text" && await first.inputValue() === "corta" && await page.getByLabel("Ripeti la password").getAttribute("type") === "password", "the eye shows the password typed, and only that one");
    await page.screenshot({ path: path.join(SHOTS, "app-password-shown.png"), fullPage: true });
    await page.getByRole("button", { name: "Nascondi la password" }).click();
    assert(await first.getAttribute("type") === "password", "the eye hides it again");
    await page.getByRole("button", { name: "Mostra la password" }).first().click();
    await page.getByLabel("Ripeti la password").fill("corta");
    await page.getByRole("button", { name: "Crea la chiave" }).click();
    await page.getByText("La password deve avere almeno 10 caratteri.").waitFor();
    assert(await first.getAttribute("type") === "password", "a password left readable is hidden once the form is sent");
    await page.getByLabel("Password (almeno 10 caratteri)").fill(PASSWORD);
    await page.getByLabel("Ripeti la password").fill(PASSWORD);
    assert(await page.getByLabel(/Tieni aperto il libretto su questo dispositivo per 12 ore/).isChecked(), "keeping the logbook open on the device is offered, ticked");
    await page.getByLabel(/Tieni aperto il libretto/).uncheck();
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

    // A car: the form, then the review before anything is sealed.
    const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    await page.getByRole("button", { name: "Aggiungi un'auto" }).click();
    await page.getByLabel(/Numero di telaio/).fill("ABC");
    await page.getByLabel("Marca").fill("Fiat");
    await page.getByLabel("Modello").fill("Panda");
    await page.getByLabel("Data di immatricolazione").fill("2021-03-15");
    await page.getByLabel("Chilometri di oggi").fill("12000");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByText("Il telaio deve avere 17 caratteri").waitFor();
    await page.getByLabel(/Numero di telaio/).fill(VIN.toLowerCase());
    await page.getByLabel(/Targa/).fill("ab123cd");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByText("Indica se l'auto è arrivata a te nuova o usata.").waitFor();
    await page.locator("input[name=how][value=used]").check();
    await page.getByLabel("Data di acquisto").fill(day(-45));
    await page.getByLabel(/Chilometri all'acquisto/).fill("12500");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByText("I chilometri di oggi non possono essere meno di quelli all'acquisto.").waitFor();
    await page.getByLabel(/Chilometri all'acquisto/).fill("11000");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByRole("heading", { name: "Controlla l'auto prima di sigillarla" }).waitFor();
    const review = await page.locator("section.review").innerText();
    assert(/Usata, dal .* con 11\.000 km/.test(review), "a used car: asked how it came, the purchase's date and km, checked against today's km, shown in the review");
    assert(review.includes(VIN) && review.includes("AB123CD") && review.includes("15 mar 2021") && review.includes("12.000 km") && /non si può cancellare/.test(review) && sent.length === 0,
      "the review shows every value, says it cannot be deleted, and nothing is sent yet");
    await page.screenshot({ path: path.join(SHOTS, "app-review.png"), fullPage: true });
    await page.getByRole("button", { name: "Modifica" }).click();
    assert((await page.getByLabel("Marca").inputValue()) === "Fiat" && (await page.getByLabel(/Targa/).inputValue()) === "ab123cd", "Edit goes back to the form with what was typed");
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByRole("button", { name: "Conferma e sigilla" }).click();
    try { await page.getByText("Fatto: è nel libretto.").waitFor({ timeout: 60000 }); } catch (e) { throw new Error("stuck on: " + (await page.locator("#app").innerText()).replace(/\s+/g, " ").slice(0, 500) + " | errors: " + errors.join(" | ")); }
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor();
    assert(sent.length === 2 && sent.every((x) => ethers.getAddress(x.to) === vehiclesAddr), "after Confirm and seal: two operations of the account, the car and its starting mileage");
    assert(Number(await vehicles.balanceOf(upAddr)) === 1, "the car is in the account");
    const all = [...files.values()].map((b) => b.toString("utf8")).join("\n");
    assert(!all.includes("Panda") && !all.includes(VIN) && !all.includes("AB123CD") && !all.includes("12000") && !all.includes("2021-03-15"), "nothing stored in the archive is in clear: make, VIN, plate, mileage, registration");
    await page.screenshot({ path: path.join(SHOTS, "app-cars.png"), fullPage: true });

    // Its story.
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.getByText("Inizio del libretto su CarTrace").waitFor();
    assert(await page.getByText(VIN).isVisible() && await page.getByText("AB123CD").isVisible() && await page.getByText("Dalla scheda dell'auto.").first().isVisible(), "the car's details open with the owner's key: VIN, plate, and the registration in the story");
    assert(await page.getByText("✓ Chilometri sigillati e verificati").isVisible(), "the starting mileage's seal matches the public record");
    async function addEntry({ kind = "fuel", date, km, cost, litres, note, photo }) {
      await page.getByRole("button", { name: "Nuova voce" }).click();
      await page.getByLabel("Tipo").selectOption(kind);
      await page.getByLabel("Data", { exact: true }).fill(date);
      await page.getByLabel("Chilometri", { exact: true }).fill(String(km));
      if (cost) await page.getByLabel(/Spesa/).fill(cost);
      if (litres) await page.getByLabel(/Litri/).fill(litres);
      if (note) await page.getByLabel(/Note/).fill(note);
      if (photo) { await page.locator("input[type=file]").setInputFiles(photo); await page.locator(".photos-field img.thumb").first().waitFor(); }
      await page.getByRole("button", { name: "Salva la voce" }).click();
      await page.getByRole("heading", { name: "Controlla la voce prima di sigillarla" }).waitFor();
      const before = sent.length;
      await page.getByRole("button", { name: "Conferma e sigilla" }).click();
      try { await page.getByText("Fatto: è nel libretto.").waitFor({ timeout: 60000 }); } catch (e) { throw new Error("stuck on: " + (await page.locator("#app").innerText()).replace(/\s+/g, " ").slice(0, 500) + " | errors: " + errors.join(" | ")); }
      await page.locator(".entries").waitFor();
      return sent.length - before;
    }
    // Two old refuellings added afterwards: they take their place by date, before the logbook's start.
    assert(await addEntry({ date: day(-40), km: 11200, cost: "50,00", litres: "30", note: "Pieno prima del viaggio" }) === 1, "an entry: one operation after its review");
    await addEntry({ date: day(-10), km: 11800, cost: "56,10", litres: "33" });
    const order = await page.locator(".entries .entry-head b").allInnerTexts();
    assert(order.join("|") === "Inizio del libretto su CarTrace|Rifornimento|Rifornimento|Acquisto|Immatricolazione", "the story is in the order things happened, newest first, with the purchase from the details: " + order.join(", "));
    assert(await page.getByText("€ 56,10 · 33,00 l · € 1,70/l").isVisible(), "an entry shows cost, litres and price per litre");
    await page.getByRole("button", { name: "Nuova voce" }).click();
    assert((await page.getByLabel(/Note/).inputValue()) === "" && (await page.getByLabel(/Spesa/).inputValue()) === "", "after a save, the next entry's form starts empty");
    await page.getByRole("button", { name: "Indietro" }).click();
    // Statistics: 1,000 km since the purchase (11,000 → 12,000), € 106,10, 63 litres; consumption from the second
    // refuelling over 600 km.
    const tiles = (await page.locator(".tiles").first().innerText()).replace(/\s+/g, " ");
    assert(/1\.?000 km percorsi da quando è tua/.test(tiles) && tiles.includes("€ 106,10 spesa totale") && tiles.includes("€ 0,11 costo al km") && tiles.includes("€ 1,68 prezzo medio al litro") && tiles.includes("5,5 l/100 km consumo medio"),
      "statistics: km driven, total spent, cost per km, price per litre, consumption: " + tiles);
    assert(tiles.includes("km all'anno dall'immatricolazione") && /revisione scaduta: controlla/.test(tiles), "tiles: km per year since registration, the inspection overdue (4 years after March 2021)");
    const thisYear = String(new Date().getFullYear());
    const choices = await page.locator("select[name=statsPeriod] option").allInnerTexts();
    assert(choices[0] === "Ultimi 12 mesi" && choices.includes(thisYear), "the spending's period: last 12 months by default, then the years: " + choices.join(", "));
    await page.locator("select[name=statsPeriod]").selectOption(thisYear);
    const yearBars = await page.locator(".chart rect.bar").count();
    const yearCaption = await page.locator(".chart figcaption").nth(1).innerText();
    assert(yearBars === 12 && /€ 106,10|€ 56,10/.test(yearCaption), "a chosen year shows its 12 months and its total: " + yearCaption.replace(/\s+/g, " "));
    await page.locator("select[name=statsPeriod]").selectOption("last12");
    // Dates of the owner's choice, and one kind: the period's figures, its chart and the summary by kind.
    await page.locator("select[name=statsPeriod]").selectOption("custom");
    await page.locator("input[name=statsFrom]").fill(day(-45));
    await page.locator("input[name=statsFrom]").dispatchEvent("change");
    await page.locator("input[name=statsTo]").fill(day(-20));
    await page.locator("input[name=statsTo]").dispatchEvent("change");
    const custom = (await page.locator(".period-box").innerText()).replace(/\s+/g, " ");
    assert(custom.includes("€ 50,00 spesa nel periodo") && custom.includes("1 voci nel periodo") && custom.includes("Riepilogo per tipo") && /1 voce · 100% · ultima il/.test(custom),
      "dates of one's choice: only the refuelling 40 days ago counts, with its summary by kind: " + custom.slice(0, 300));
    await page.locator("select[name=statsPeriod]").selectOption("last12");
    await page.locator("select[name=statsKind]").selectOption("fuel");
    const fuelOnly = (await page.locator(".period-box").innerText()).replace(/\s+/g, " ");
    assert(fuelOnly.includes("€ 106,10 spesa per rifornimento") && fuelOnly.includes("Spesa per mese · Rifornimento"), "one kind alone: its spending and its chart: " + fuelOnly.slice(0, 200));
    await page.locator("select[name=statsKind]").selectOption("all");
    const vinBox = await page.locator(".details dd").first().boundingBox();
    assert(vinBox && vinBox.height < 30, "on a phone the VIN stays on one line, under its label");
    assert(await page.locator("footer a[href='https://www.chainintegrate.it/']").count() === 1 && await page.locator("footer a[href='https://account.chainintegrate.it/']").count() === 1, "the footer: a service by Chain Integrate, the account, privacy, terms, contacts");
    const counts = [await page.locator(".chart polyline.line").count(), await page.locator(".chart rect.bar").count(), await page.locator(".kinds li").count()];
    assert(counts.join() === "1,12,1", "charts: mileage over time, 12 months of spending, spending by kind: " + counts.join());
    // Mistakes are shown, not hidden: a lower reading, a date before the registration.
    await addEntry({ kind: "km", date: day(-5), km: 9000 });
    assert(await page.getByText(/Attenzione: 9\.?000 km dopo 11\.800 km/).isVisible(), "a mileage lower than the one before (by date) is flagged");
    await addEntry({ kind: "note", date: "2020-06-01", km: 100 });
    const story2 = (await page.locator(".entries").innerText()).replace(/\s+/g, " ");
    assert(story2.includes("Questa voce ha una data precedente all'immatricolazione: controllala."), "an entry dated before the registration is flagged: " + story2.slice(-300));
    assert((await page.locator(".tiles").first().innerText()).replace(/\s+/g, " ").match(/1\.?000 km percorsi da quando è tua/) !== null, "a flagged entry does not change the statistics");
    // A photo of the receipt: re-encoded on the device without its hidden data, encrypted, shown back in the story.
    const zlib = require("zlib");
    const pngChunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(td) >>> 0 : 0); return Buffer.concat([len, td, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(48, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.alloc((64 * 3 + 1) * 48); for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) { const o = y * (64 * 3 + 1) + 1 + x * 3; raw[o] = x * 4; raw[o + 1] = y * 5; raw[o + 2] = 200; }
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", ihdr), pngChunk("tEXt", Buffer.from("Comment\0SECRET-GPS-45.4642N-9.1900E")), pngChunk("IDAT", zlib.deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]);
    const blobsBefore = [...files.values()].filter((b) => b.subarray(0, 4).toString() === "CTF1").length;
    await addEntry({ kind: "service", date: day(-2), km: 11950, cost: "120,00", note: "Tagliando", photo: { name: "ricevuta.png", mimeType: "image/png", buffer: png } });
    const blobs = [...files.values()].filter((b) => b.subarray(0, 4).toString() === "CTF1");
    assert(blobs.length === blobsBefore + 1 && !blobs.some((b) => b.includes(Buffer.from("SECRET-GPS")) || b.includes(Buffer.from("IHDR"))), "the photo is stored encrypted: no image, no hidden text in clear");
    const shown = page.locator(".entries img.thumb.ready").first();
    await shown.waitFor({ timeout: 30000 });
    // Opened as the owner would: the password opens the logbook key, which opens the car key, which opens the photo.
    const C = require("../site/lib/crypto");
    const keyRec = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", upAddr.toLowerCase() + ".json"), "utf8")).versions.at(-1).record;
    const ownerKey2 = await C.unlockWithPassword(keyRec, PASSWORD);
    const detailsFile = [...files.values()].find((b) => { try { return Array.isArray(C.parseFile(b).keys); } catch { return false; } });
    const carKey = await C.unwrapMine(C.parseFile(detailsFile).keys, ownerKey2, keyRec.publicKey);
    const photoPlain = Buffer.from(await C.decryptBlob(carKey, "car:1", new Uint8Array(blobs.at(-1))));
    const w = await shown.evaluate((img) => img.naturalWidth);
    assert(photoPlain[0] === 0xff && photoPlain[1] === 0xd8 && !photoPlain.includes(Buffer.from("SECRET-GPS")) && w === 64, "the photo: re-encoded as JPEG on the device, its hidden text gone, shown back in the story");
    await shown.click();
    await page.locator(".lightbox img").waitFor();
    await page.locator(".lightbox").click();
    assert(await page.locator(".lightbox").count() === 0, "a photo opens large and closes");

    // A new version of the details: the review shows what changes; the story keeps the update.
    await page.getByRole("button", { name: "Modifica la scheda" }).click();
    await page.getByLabel(/Versione/).fill("1.2 Easy");
    await page.getByLabel(/Targa/).fill("ab999zz");
    await page.getByRole("button", { name: "Controlla le modifiche" }).click();
    await page.getByRole("heading", { name: "Controlla la nuova versione della scheda" }).waitFor();
    const changes = (await page.locator("section.review").innerText()).replace(/\s+/g, " ");
    assert(changes.includes("AB123CD → AB999ZZ") && changes.includes("— → 1.2 Easy") && !changes.includes("Marca"), "the details' review shows only what changes, old → new: " + changes.slice(0, 200));
    const sentBefore = sent.length;
    await page.getByRole("button", { name: "Conferma e sigilla" }).click();
    await page.getByText("Fatto: è nel libretto.").waitFor({ timeout: 60000 });
    await page.locator(".entries").waitFor();
    assert(sent.length === sentBefore + 1 && (await page.getByText("AB999ZZ").isVisible()) && (await page.getByRole("heading", { name: "Fiat Panda 1.2 Easy" }).isVisible()), "the new version is sealed (one operation) and shown");
    assert(await page.getByText("Scheda aggiornata").isVisible(), "the story keeps the update");

    // The same car again: the review says it is already in the logbook.
    await page.getByRole("button", { name: /Le mie auto/ }).click();
    await page.getByRole("button", { name: "Aggiungi un'auto" }).click();
    await page.getByLabel(/Numero di telaio/).fill(VIN);
    await page.getByLabel("Marca").fill("Fiat");
    await page.getByLabel("Modello").fill("Panda");
    await page.getByLabel("Data di immatricolazione").fill("2021-03-15");
    await page.getByLabel("Chilometri di oggi").fill("12000");
    await page.locator("input[name=how][value=new]").check();
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByRole("heading", { name: "Controlla l'auto prima di sigillarla" }).waitFor();
    assert(await page.getByText(/Questa auto è già nel tuo libretto/).isVisible(), "adding a car already in the logbook is flagged in the review");
    await page.getByRole("button", { name: "Modifica" }).click();
    await page.getByRole("button", { name: "Indietro" }).click();
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.locator(".entries").waitFor();
    await page.screenshot({ path: path.join(SHOTS, "app-car.png"), fullPage: true });

    // Coming back: the session stays, the key asks for the password.
    await page.goto(url);
    await page.getByRole("heading", { name: "Apri il tuo libretto" }).waitFor();
    await openLogbook(page, "password sbagliata");
    await page.getByText("Password non corretta.").waitFor({ timeout: 30000 });
    await openLogbook(page, PASSWORD, true);
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 30000 });
    assert(true, "back later: the session stays, the password opens the logbook (a wrong one is refused)");

    // Kept open on the device: the page closed in the background comes back open, with what was being typed.
    await page.goto(url);
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 30000 });
    assert(await page.getByRole("heading", { name: "Apri il tuo libretto" }).count() === 0, "kept open on the device: reopening the page asks no password");
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.getByRole("button", { name: "Nuova voce" }).click();
    await page.getByLabel("Tipo").selectOption("service");
    await page.getByLabel("Chilometri", { exact: true }).fill("12345");
    await page.getByLabel(/Note/).fill("Scritta prima della foto");
    await page.locator("input[type=file]").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
    await page.locator(".photos-field img.thumb").first().waitFor();
    await page.evaluate(() => new Promise((r) => { window.dispatchEvent(new Event("pagehide")); setTimeout(r, 500); })); // Android closes the page
    await page.goto(url);
    await page.getByText("Ripreso da dove eri rimasto.").waitFor({ timeout: 30000 });
    assert((await page.getByLabel("Chilometri", { exact: true }).inputValue()) === "12345" && (await page.getByLabel(/Note/).inputValue()) === "Scritta prima della foto" && (await page.getByLabel("Tipo").inputValue()) === "service" && await page.locator(".photos-field img.thumb").count() === 1,
      "the page closed by the phone comes back on the new entry, with what was typed and the photo");
    await page.getByRole("button", { name: "Indietro" }).click();
    const kept = await page.evaluate(() => new Promise((r) => { const q = indexedDB.open("cartrace"); q.onsuccess = () => { const g = q.result.transaction("device").objectStore("device").get("key"); g.onsuccess = () => r({ type: g.result && g.result.privateKey && g.result.privateKey.type, extractable: g.result && g.result.privateKey && g.result.privateKey.extractable, keys: Object.keys(g.result || {}).sort().join() }); }; }));
    assert(kept.type === "private" && kept.extractable === false && kept.keys === "account,privateKey,publicKey,until", "the device keeps the key as one the browser cannot export, with its account and end time: " + JSON.stringify(kept));
    const copies = await page.evaluate(async () => (await (await caches.open("cartrace-files")).keys()).length);
    assert(copies >= 5, "the encrypted files already read are kept on the device, for a page reopened by the phone: " + copies);
    await page.getByRole("button", { name: "Esci" }).click();
    await page.getByText("Sei uscito.").waitFor();
    assert(!(await page.evaluate(() => caches.has("cartrace-files"))), "signing out erases the files' copies");
    await page.getByRole("button", { name: "Entra con ChainIntegrate Account" }).click();
    await page.getByRole("heading", { name: "Apri il tuo libretto" }).waitFor({ timeout: 30000 });
    assert(true, "signing out closes the logbook on the device: the password is asked again");

    // A lost password: the 24 words and a new one.
    await page.goto(url);
    await page.getByRole("button", { name: "Ho perso la password" }).click();
    await page.getByLabel("Le 24 parole").fill(words.join(" ").toUpperCase());
    await page.getByLabel(/Nuova password/).fill("una nuova password lunga");
    await page.getByLabel(/Tieni aperto il libretto/).uncheck();
    await page.getByRole("button", { name: "Apri e cambia password" }).click();
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 60000 });
    const after = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", upAddr.toLowerCase() + ".json"), "utf8"));
    assert(after.versions.length === 2 && after.versions[1].record.publicKey === after.versions[0].record.publicKey, "the recovery code opens the logbook and sets a new password (same key, a new version kept)");
    await page.goto(url);
    await openLogbook(page, "una nuova password lunga");
    await page.getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 30000 });
    assert(true, "the new password opens it");

    // ---- Handing a car over to another ChainIntegrate Account.
    const buyerSent = [];
    const buyer = await openAccount(buyerAddr, buyerKey, buyerSent);
    async function createKey(pg, password) {
      await pg.goto(url);
      await pg.getByRole("button", { name: "Entra con ChainIntegrate Account" }).click();
      await pg.getByLabel("Password (almeno 10 caratteri)").fill(password);
      await pg.getByLabel("Ripeti la password").fill(password);
      await pg.getByLabel(/Tieni aperto il libretto/).uncheck();
      await pg.getByRole("button", { name: "Crea la chiave" }).click();
      await pg.getByRole("heading", { name: "Il tuo codice di recupero" }).waitFor({ timeout: 30000 });
      const ws = await pg.locator("ol.words li").allInnerTexts();
      const asks2 = pg.locator("form label");
      for (let i = 0; i < await asks2.count(); i++) { const k = Number((await asks2.nth(i).innerText()).match(/numero (\d+)/)[1]); await asks2.nth(i).locator("input").fill(ws[k - 1]); }
      await pg.getByRole("button", { name: "Le ho scritte, continua" }).click();
      await pg.locator("p.empty").first().waitFor({ timeout: 30000 });
    }
    // The seller first tries an account with no logbook yet.
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.getByRole("button", { name: "Vendi o cedi" }).click();
    await page.getByLabel(/Cerca chi riceve/).fill("Mario");
    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await page.locator(".people .person").first().waitFor();
    assert(await page.locator(".people .person:disabled").count() === 2 && await page.getByText("Non ha ancora un libretto CarTrace").first().isVisible(), "searching by name: accounts without a CarTrace logbook are shown but cannot be chosen");
    await createKey(buyer, "password del compratore");
    const buyerTag = "@Mario#" + buyerAddr.slice(2, 6).toLowerCase();
    assert((await buyer.locator(".my-name").innerText()).includes(buyerTag), "the buyer sees the name the seller will find: " + buyerTag);

    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await page.locator(".people .person:not(:disabled)").first().waitFor();
    assert(await page.locator(".people .person").count() === 2 && await page.locator(".people .person:not(:disabled)").count() === 1, "two accounts named Mario: only the one with a logbook can be chosen, the #abcd sets them apart");
    await page.getByRole("button", { name: new RegExp(buyerTag) }).click();
    await page.screenshot({ path: path.join(SHOTS, "app-search.png"), fullPage: true });
    await page.getByRole("button", { name: `Controlla l'offerta a ${buyerTag}` }).click();
    await page.getByRole("heading", { name: "Controlla l'offerta prima di sigillarla" }).waitFor();
    const offerReview = (await page.locator("section.review").innerText()).replace(/\s+/g, " ");
    assert(offerReview.includes(buyerTag) && offerReview.includes(buyerAddr) && offerReview.includes("Passa anche le mie voci") && /anche se poi annulli/.test(offerReview), "the offer's review: the buyer, the entries handed over, that the buyer reads at once: " + offerReview.slice(0, 400));
    let n0 = sent.length;
    await page.getByRole("button", { name: "Conferma e offri" }).click();
    await page.getByText(/computer o da un telefono amministratore/).waitFor({ timeout: 60000 });
    assert(sent.length === n0 + 1, "from an access computer the offer is refused with a plain message (the details' new version went through)");
    await page.getByRole("button", { name: "Conferma e offri" }).click();
    await page.getByText(/Offerta inviata/).waitFor({ timeout: 60000 });
    assert(sent.length === n0 + 2, "trying again sends only the offer: the details for the buyer were sealed once");
    assert(await page.getByText(/in attesa che accetti/).isVisible() && await page.getByRole("button", { name: "Annulla l'offerta" }).isVisible(), "the car shows the offer waiting, which can be cancelled");

    // The buyer sees the car offered, opens its details and receives it.
    await buyer.goto(url);
    await openLogbook(buyer, "password del compratore");
    await buyer.getByRole("heading", { name: "Auto offerte a te" }).waitFor({ timeout: 30000 });
    await buyer.getByRole("button", { name: /Fiat Panda/ }).click();
    await buyer.getByRole("heading", { name: "Ricevi l'auto" }).waitFor();
    assert(await buyer.getByText(VIN).isVisible() && await buyer.getByText("AB999ZZ").isVisible(), "the buyer reads the details before receiving");
    assert((await buyer.getByLabel(/Chilometri alla consegna/).inputValue()) === "12000" && /ultima lettura sigillata è 12\.000 km/.test(await buyer.locator("section.review").innerText()),
      "receiving asks the handover's km, filled with the latest sealed reading");
    await buyer.getByLabel(/Chilometri alla consegna/).fill("12150");
    await buyer.getByRole("button", { name: "Ricevi l'auto" }).last().click();
    await buyer.getByText("Fatto: l'auto è nel tuo libretto.").waitFor({ timeout: 60000 });
    const panda = (await vehicles.tokenIdsOf(buyerAddr))[0];
    assert(panda && ethers.getAddress(await vehicles.tokenOwnerOf(panda)) === buyerAddr && buyerSent.length === 2, "received: the car is the buyer's (acceptance, then the details with the buyer's key alone)");
    await buyer.getByRole("button", { name: /Fiat Panda/ }).click();
    await buyer.locator(".entries").waitFor();
    const prevTags = await buyer.locator(".entries .tag", { hasText: "Proprietario precedente" }).count();
    assert(prevTags >= 5 && await buyer.getByText("Pieno prima del viaggio").isVisible(), "the buyer reads the story, the earlier owner's entries marked as such: " + prevTags);
    await buyer.locator(".entries img.thumb.ready").first().waitFor({ timeout: 30000 });
    assert(true, "the earlier owner's photo opens for the buyer");
    // The buyer's next entry: under a new key, which the seller never had.
    await buyer.getByRole("button", { name: "Nuova voce" }).click();
    await buyer.getByLabel("Tipo").selectOption("note");
    await buyer.getByLabel("Chilometri", { exact: true }).fill("12200");
    await buyer.getByLabel(/Note/).fill("Voce del nuovo proprietario");
    await buyer.getByRole("button", { name: "Salva la voce" }).click();
    await buyer.getByRole("button", { name: "Conferma e sigilla" }).click();
    await buyer.getByText("Voce del nuovo proprietario").waitFor({ timeout: 60000 });
    {
      const sellerRec = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", upAddr.toLowerCase() + ".json"), "utf8")).versions.at(-1).record;
      const sellerKey = await C.unlockWithPassword(sellerRec, "una nuova password lunga");
      const parsed = [...files.values()].map((b) => { try { return { b, f: C.parseFile(b) }; } catch { return null; } }).filter(Boolean);
      const sellerKeys = {};
      for (const { f } of parsed) if (Array.isArray(f.keys)) { const k = await C.unwrapMine(f.keys, sellerKey, sellerRec.publicKey); if (k) sellerKeys[f.kid] = k; }
      let readable = "";
      for (const { b, f } of parsed) if (sellerKeys[f.kid]) { try { readable += JSON.stringify(await C.decryptFile(sellerKeys[f.kid], b)); } catch { /* not that key */ } }
      assert(readable.includes("Pieno prima del viaggio") && !readable.includes("Voce del nuovo proprietario") && !readable.includes("12150"),
        "after the handover the seller still opens what they wrote, never what the buyer writes next (nor the buyer's details): keys " + Object.keys(sellerKeys).join(","));
    }
    const buyerDetails = (await buyer.locator(".details").first().innerText()).replace(/\s+/g, " ");
    const buyerTiles = (await buyer.locator(".tiles").first().innerText()).replace(/\s+/g, " ");
    assert(/Usata, dal .* con 12\.150 km/.test(buyerDetails) && !/da quando è tua/.test(buyerTiles) && /12\.150 km/.test(await buyer.locator(".entries").innerText()),
      "for the buyer the car is used from the handover, at its km: the seller's km and spending are not theirs: " + buyerDetails + " | " + buyerTiles);
    await page.goto(url);
    await openLogbook(page, "una nuova password lunga");
    await page.getByText("Non hai ancora auto nel libretto.").waitFor({ timeout: 30000 });
    assert(true, "the seller's logbook no longer has the car");

    // Without the entries: the buyer of a second car gets its details, not the seller's entries.
    await page.getByRole("button", { name: "Aggiungi un'auto" }).click();
    await page.getByLabel(/Numero di telaio/).fill("ZFA31200000123456");
    await page.getByLabel("Marca").fill("Fiat");
    await page.getByLabel("Modello").fill("500");
    await page.getByLabel("Data di immatricolazione").fill("2019-05-02");
    await page.getByLabel("Chilometri di oggi").fill("40000");
    await page.locator("input[name=how][value=new]").check();
    await page.getByRole("button", { name: "Salva l'auto" }).click();
    await page.getByRole("button", { name: "Conferma e sigilla" }).click();
    await page.getByText("Fatto: è nel libretto.").waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: /Fiat 500/ }).click();
    await page.getByRole("button", { name: "Nuova voce" }).click();
    await page.getByLabel("Tipo").selectOption("note");
    await page.getByLabel("Chilometri", { exact: true }).fill("40100");
    await page.getByLabel(/Note/).fill("Nota privata del venditore");
    await page.getByRole("button", { name: "Salva la voce" }).click();
    await page.getByRole("button", { name: "Conferma e sigilla" }).click();
    await page.getByText("Nota privata del venditore").waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: "Vendi o cedi" }).click();
    await page.getByLabel(/Cerca chi riceve/).fill(buyerTag);
    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(buyerTag) }).click();
    await page.getByLabel(/Non passare le mie voci/).check();
    await page.getByRole("button", { name: `Controlla l'offerta a ${buyerTag}` }).click();
    await page.getByRole("button", { name: "Conferma e offri" }).click();
    await page.getByText(/Offerta inviata/).waitFor({ timeout: 60000 });
    assert(await page.getByText("Nota privata del venditore").isVisible(), "the seller still reads their own entries (earlier key) while the offer waits");
    await buyer.goto(url);
    await openLogbook(buyer, "password del compratore");
    await buyer.getByRole("button", { name: /Fiat 500/ }).click();
    assert((await buyer.getByLabel(/Chilometri alla consegna/).inputValue()) === "40100", "without the entries, the offer still brings the latest reading");
    await buyer.getByRole("button", { name: "Ricevi l'auto" }).last().click();
    await buyer.getByText("Fatto: l'auto è nel tuo libretto.").waitFor({ timeout: 60000 });
    await buyer.getByRole("button", { name: /Fiat 500/ }).click();
    await buyer.locator(".entries").waitFor();
    const story500 = (await buyer.locator(".entries").innerText()).replace(/\s+/g, " ");
    assert(story500.includes("2 voci del proprietario precedente") && !story500.includes("Nota privata del venditore"), "without the entries: the buyer sees how many, not what they say: " + story500.slice(0, 160));
    assert(story500.includes("Passaggio di proprietà") && story500.includes("Offerta a un altro account") && await buyer.getByText("Libretto di un privato").isVisible(), "the story names the offer and the change of owner; the car is a private owner's logbook, not \"created by you\"");
    await buyer.screenshot({ path: path.join(SHOTS, "app-received.png"), fullPage: true });

    // The buyer moves the Panda to another account of theirs: the first owner's account stands in for it.
    const tilesOf = async (pg) => (await pg.locator(".tiles").first().innerText()).replace(/\s+/g, " ");
    await buyer.getByRole("button", { name: /Torna alle auto|Le mie auto/ }).first().click();
    await buyer.getByRole("button", { name: /Fiat Panda/ }).click();
    await buyer.locator(".entries").waitFor();
    const before = await tilesOf(buyer);
    await buyer.getByRole("button", { name: "Sposta su un altro mio account" }).click();
    assert(await buyer.locator("input[name=withEntries]").count() === 0, "moving to one's other account: no choice about the entries, all of them move");
    await buyer.getByLabel(/Cerca il tuo altro account/).fill("Simone");
    await buyer.getByRole("button", { name: "Cerca", exact: true }).click();
    const other = "#" + upAddr.slice(2, 6).toLowerCase();
    await buyer.getByRole("button", { name: new RegExp(other) }).click();
    await buyer.screenshot({ path: path.join(SHOTS, "app-move.png"), fullPage: true });
    await buyer.getByRole("button", { name: /Controlla lo spostamento a/ }).click();
    await buyer.screenshot({ path: path.join(SHOTS, "app-move-review.png"), fullPage: true });
    await buyer.getByRole("button", { name: "Conferma e sposta" }).click();
    await buyer.getByText(/Quasi fatto/).waitFor({ timeout: 60000 });
    await page.goto(url);
    await openLogbook(page, "una nuova password lunga");
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.getByRole("heading", { name: "Sposta l'auto su questo account" }).waitFor();
    assert(await page.getByLabel(/Chilometri alla consegna/).count() === 0 && await page.getByText(/Conferma solo se anche l'altro account è tuo/).isVisible(), "confirming the move: no handover km, and a warning if the other account is not one's own");
    await page.screenshot({ path: path.join(SHOTS, "app-move-receive.png"), fullPage: true });
    await page.getByRole("button", { name: "È mia, sposta qui" }).click();
    await page.getByText(/Fatto: l'auto è su questo account/).waitFor({ timeout: 60000 });
    // The sender's page was left open on the car: it follows by itself.
    await buyer.getByText(/Passaggio concluso/).waitFor({ timeout: 45000 });
    assert(await buyer.getByRole("heading", { name: "Le mie auto" }).isVisible() && await buyer.locator("ul.cars").getByRole("button", { name: /Fiat Panda/ }).count() === 0,
      "the page left open on the car that moved says so and goes back to the list, without a reload");
    await buyer.screenshot({ path: path.join(SHOTS, "app-passed.png"), fullPage: true });
    await page.getByRole("button", { name: /Fiat Panda/ }).click();
    await page.locator(".entries").waitFor();
    const movedStory = (await page.locator(".entries").innerText()).replace(/\s+/g, " ");
    const movedDetails = (await page.locator(".details").first().innerText()).replace(/\s+/g, " ");
    assert(await tilesOf(page) === before && movedDetails === buyerDetails, "after the move the way it came to its owner and the statistics are unchanged: " + movedDetails);
    assert(movedStory.includes("Voce del nuovo proprietario") && movedStory.includes("Pieno prima del viaggio") && !movedStory.includes("Non te le ha passate"), "the whole story moves, across the keys of both owners");
    assert(/Cambio di account/.test(movedStory) && (movedStory.match(/Passaggio di proprietà/g) || []).length === 1, "the story says change of account, not another change of owner");
    assert(await page.locator(".entries li", { hasText: "Voce del nuovo proprietario" }).locator(".tag").count() === 0, "the entries written from the other account are the owner's own");
    await page.locator(".entries img.thumb.ready").first().waitFor({ timeout: 30000 });
    assert(true, "the photos open after the move");
    await page.screenshot({ path: path.join(SHOTS, "app-moved.png"), fullPage: true });

    // Sold after a move, with the entries: the buyer reads the whole story, and the seller's accounts are both the earlier owner's.
    await page.getByRole("button", { name: "Vendi o cedi" }).click();
    await page.getByLabel(/Cerca chi riceve/).fill(buyerTag);
    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(buyerTag) }).click();
    await page.getByRole("button", { name: `Controlla l'offerta a ${buyerTag}` }).click();
    await page.getByRole("button", { name: "Conferma e offri" }).click();
    await page.getByText(/Offerta inviata/).waitFor({ timeout: 60000 });
    await buyer.getByRole("button", { name: "Aggiorna" }).click();
    await buyer.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).waitFor({ timeout: 10000 });
    assert(true, "\"Refresh\" on a list left open shows the car just offered");
    await buyer.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await buyer.getByRole("button", { name: "Ricevi l'auto" }).last().click();
    await buyer.getByText("Fatto: l'auto è nel tuo libretto.").waitFor({ timeout: 60000 });
    await buyer.getByRole("button", { name: /Fiat Panda/ }).click();
    await buyer.locator(".entries").waitFor();
    const resold = (await buyer.locator(".entries").innerText()).replace(/\s+/g, " ");
    assert(resold.includes("Pieno prima del viaggio") && resold.includes("Voce del nuovo proprietario") && resold.includes("Cambio di account") && (resold.match(/Passaggio di proprietà/g) || []).length === 2,
      "sold after a move: the buyer reads the whole story, with two changes of owner and one of account");
    assert(await buyer.locator(".entries li", { hasText: "Pieno prima del viaggio" }).locator(".tag").count() === 1 && /Usata, dal .* con 12\.200 km/.test((await buyer.locator(".details").first().innerText()).replace(/\s+/g, " ")), "and it is a used car for the buyer again");
    await buyer.context().close();
    await page.goto(url);
    await openLogbook(page, "una nuova password lunga");
    await page.getByRole("heading", { name: "Le mie auto" }).waitFor({ timeout: 30000 });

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
