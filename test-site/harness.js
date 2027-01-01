// What the browser tests of the owners' space share: a local Hardhat node on a port of its own, the contracts, the
// site with the real /api/ (api/lib/app.js), a stand-in for the account service (these profiles are ChainIntegrate
// Accounts), for ChainIntegrate's file archive and gateway, and browsers with a stand-in ChainIntegrate Account
// announced with EIP-6963: it signs the sign-in with the profile's key and sends its calls (Hardhat impersonation).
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
const SHOTS = process.env.SHOTS || path.join(__dirname, "out");
const ADMIN_PERMS = 0x7f3f06n;
const artifact = (dir, name) => require(path.join(ROOT, "artifacts", "contracts", dir, `${name}.sol`, `${name}.json`));

/** Opens the logbook with its password, without keeping it open on the device (unless keep). */
async function openLogbook(pg, password, keep = false) {
  await pg.getByLabel("Password", { exact: true }).fill(password);
  await pg.getByLabel(/Tieni aperto il libretto/).setChecked(keep);
  await pg.getByRole("button", { name: "Apri", exact: true }).click();
}

/** A first visit: sign-in, the logbook's key, the recovery words typed back. */
async function createKey(pg, url, password) {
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

async function start({ port }) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const rpc = `http://127.0.0.1:${port}`;
  const node = spawn(process.execPath, [require.resolve("hardhat/internal/cli/cli"), "node", "--port", String(port)], { cwd: ROOT, stdio: "ignore" });
  let browser, server;
  const errors = [];
  const stop = async () => { if (browser) await browser.close(); if (server) { server.close(); server.closeAllConnections(); } node.kill(); };
  try {
    const provider = new ethers.JsonRpcProvider(rpc, 31337, { staticNetwork: true });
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
    // A third one, "Anna".
    const annaKey = ethers.Wallet.createRandom();
    const annaAddr = await (await deploy("test", "MockUniversalProfile", [[annaKey.address], [ADMIN_PERMS]])).getAddress();
    await provider.send("hardhat_setBalance", [annaAddr, "0x56BC75E2D63100000"]);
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
    const requests = []; // every address asked to this origin, for the tests that look at what a page may read
    let api = null;
    const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    server = http.createServer((req, res) => {
      requests.push(req.url);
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
      config: { chainId: 31337, origin, domain: new URL(origin).host, rpc, vinKey: Buffer.alloc(32, 9), sessionKey: "k".repeat(40), dataDir,
        limits: { perIpPerMinute: 10000, rpcPerIpPerMinute: 10000, carLimit: 10, vehicleIdPerDay: { owner: 20, business: 50 }, uploadsPerDay: { owner: 100, business: 100, operator: 100 }, uploadBytesPerDay: { owner: 1e8, business: 1e8, operator: 1e8 } } },
      chain: createChain({ provider, factory: await factory.getAddress(), vehicleRegistry: await vehicles.getAddress() }),
      isAccount: async (a) => [upAddr, buyerAddr, annaAddr].includes(ethers.getAddress(a)),
      ipfsAdd: async (bytes) => { const cid = "Qm" + ethers.keccak256(bytes).slice(2, 46); files.set(cid, Buffer.from(bytes)); return cid; },
      ledger: { append() {} },
      log: { error: (...a) => console.log("api:", ...a) },
      profiles: {
        search: async (q) => (/mario/i.test(q) ? [{ address: buyerAddr, name: "Mario", tag: "@Mario#" + buyerAddr.slice(2, 6).toLowerCase(), picture: null }, { address: otherMario, name: "Mario", tag: "@Mario#" + otherMario.slice(2, 6).toLowerCase(), picture: null }] : /simone/i.test(q) ? [{ address: upAddr, name: "Simone", tag: "@Simone#" + upAddr.slice(2, 6).toLowerCase(), picture: null }] : /anna/i.test(q) ? [{ address: annaAddr, name: "Anna", tag: "@Anna#" + annaAddr.slice(2, 6).toLowerCase(), picture: null }] : []),
        byAddress: async (a) => { const name = a === buyerAddr ? "Mario" : a === annaAddr ? "Anna" : "Simone"; return { address: a, name, tag: `@${name}#${a.slice(2, 6).toLowerCase()}`, picture: null }; },
      },
    });
    await buildApp({ config: { rpc: "/api/rpc", chainId: 31337, vehicleRegistry: await vehicles.getAddress(), deployBlock, ipfsGateway: origin }, outDir: out });

    browser = await chromium.launch();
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
    return { provider, vehicles, upAddr, ownerKey, buyerAddr, buyerKey, annaAddr, annaKey, url: `${origin}/app/`, openAccount, errors, requests, files, dataDir, stop };
  } catch (e) { await stop(); throw e; }
}

/** A car's page with everything open: the whole story, all the statistics, the details. */
async function openAll(pg) {
  await pg.locator(".story").waitFor();
  const more = pg.getByRole("button", { name: /Mostra tutta la storia|Show the whole story/ });
  if (await more.count()) await more.click();
  for (const f of await pg.locator("details.fold:not([open]) > summary").all().then((x) => x.reverse())) await f.click();
}
/** The figures on a car's page, the first ones and those in "All statistics" (not the period's). */
const carTiles = async (pg) => (await pg.locator(".car-tiles").allInnerTexts()).join(" ").replace(/\s+/g, " ");

module.exports = { start, openLogbook, createKey, openAll, carTiles, SHOTS };
