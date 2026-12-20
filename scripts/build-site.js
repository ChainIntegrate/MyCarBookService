// Builds CarTrace's site: site/src/*.html with the words of site/strings.js, into site/www (Italian at the
// root, English in /en/). site/www is committed and served as it is by nginx (no build on the server).
//
// The site never names the technology underneath (docs/DESIGN.md): the build stops if a page, a script
// or a stylesheet in site/www holds one of the FORBIDDEN words.
//
//   node scripts/build-site.js
const fs = require("fs");
const path = require("path");
const strings = require("../site/strings.js");
const { buildOperator, buildApp, configFromDeployment } = require("./lib-build-operator");
const appWords = require("../site/app/strings.js");

const SRC = path.join(__dirname, "..", "site", "src");
const OUT = path.join(__dirname, "..", "site", "www");

const FORBIDDEN = [
  /blockchain/i, /block\s*chain/i, /\bchain\b(?!\s+integrate)/i, /on-?chain/i, /lukso/i, /\blyx\b/i, /ethereum/i, /\beth\b/i,
  /\btoken/i, /\bnft/i, /wallet/i, /\bcrypto/i, /\bcripto/i, /web3/i, /mainnet/i, /testnet/i,
  /smart\s*contract/i, /\bcontract\b/i, /solidity/i, /\bipfs\b/i, /\bhash/i, /ledger/i, /decentrali/i,
  /registro distribuito/i, /distributed/i, /blockscout/i, /universal profile/i, /\blsp\d/i, /\beip-?\d/i,
  /\bgas\b/i, /relayer/i, /seed phrase/i, /private key/i, /chiave privata/i, /\bminin?g?\b/i, /\bmint/i,
];

function render(template, words) {
  return template.replace(/\{\{(\w+)(\|url)?\}\}/g, (_, key, url) => {
    if (!(key in words)) throw new Error(`missing word "${key}" (${words.lang})`);
    return url ? encodeURIComponent(words[key]) : words[key];
  });
}

function check(file, text) {
  for (const re of FORBIDDEN) {
    const m = text.match(re);
    if (m) {
      const at = text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, " ");
      throw new Error(`${path.relative(OUT, file)}: forbidden word "${m[0]}" in "…${at}…"`);
    }
  }
}

// ChainIntegrate's own pages (not linked, not indexed): they may name the technology. The owners' space's bundle
// (assets/app.js) holds libraries' code, not words a client reads: its words (site/app/strings.js) are checked below.
const INTERNAL = new Set(["operator.html", "assets/operator.js", "assets/ops.css", "assets/app.js"]);

/** Every word of the owners' space, the functions called with sample values. */
function appTexts() {
  const out = [];
  const walkWords = (v) => {
    if (typeof v === "string") out.push(v);
    else if (typeof v === "function") {
      // Called with sample values: numbers, or an account's address.
      let text;
      try { text = v(3, 10); } catch { text = v("0x" + "1".repeat(40)); }
      out.push(String(text));
    }
    else if (v && typeof v === "object") Object.values(v).forEach(walkWords);
  };
  walkWords(appWords);
  return out.join("\n");
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

(async () => {
for (const name of fs.readdirSync(SRC).filter((f) => f.endsWith(".html"))) {
  const template = fs.readFileSync(path.join(SRC, name), "utf8");
  for (const words of Object.values(strings)) {
    const dir = path.join(OUT, words.path);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), render(template, words));
  }
}

const deployment = configFromDeployment(path.join(__dirname, "..", "deployments", "luksoMainnet.json"));
const origins = await buildOperator({ config: deployment, outDir: OUT });
await buildApp({ config: { rpc: deployment.rpc, chainId: deployment.chainId, vehicleRegistry: deployment.vehicleRegistry, deployBlock: deployment.deployBlock, ipfsGateway: deployment.ipfsGateway }, outDir: OUT });
check(path.join(OUT, "app", "strings"), appTexts());

for (const file of walk(OUT)) {
  const rel = path.relative(OUT, file).split(path.sep).join("/");
  if (INTERNAL.has(rel)) continue;
  if (/\.(html|js|css|svg|txt|json)$/.test(file)) check(file, fs.readFileSync(file, "utf8"));
  check(file, rel);
}
console.log(`site/www built: ${Object.keys(strings).join(", ")}; no forbidden words; operator page (RPC ${origins.rpc}, IPFS ${origins.ipfs}); owners' space`);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
