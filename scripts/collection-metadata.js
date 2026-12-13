// Uploads the vehicle registry's collection card (LSP4Metadata: description, link, icon, cover image) to
// ChainIntegrate's IPFS node and prints the ipfs:// address to paste into the operator page, which writes
// it on the registry from ChainIntegrate's Universal Profile. Run where the node's API is reachable (the
// production server):
//
//   IPFS_API_URL=http://<node>:5001 [IPFS_API_AUTH="Basic …"] node scripts/collection-metadata.js
//
// --dry-run builds and prints the JSON without uploading. The images are tools/lsp4/ (the site's logo,
// square, and its link-sharing image, 1.91:1). Every file is pinned; the JSON's hash is the one the operator page checks.
"use strict";
const fs = require("fs");
const path = require("path");
const { keccak256 } = require("ethers");
const L = require("../site/ops/lsp");

const GATEWAY = "https://ipfs.chainintegrate.it/ipfs/";
const DIR = path.join(__dirname, "..", "tools", "lsp4");
// LSP4 allows several sizes of the same picture, each with its width, height and hash; LUKSO's examples
// use a 256 px icon and pictures around 1000 px. The largest comes first.
const ICONS = ["icon-512.png", "icon-256.png"];
const COVERS = ["cover-1200x630.png", "cover-600x315.png"];
const MAX_BYTES = 1024 * 1024; // keep each file small: wallets and explorers load them in lists

const DESCRIPTION =
  "CarTrace, by ChainIntegrate: the vehicle registry. Each token is a vehicle's logbook, with the services " +
  "signed by certified workshops, dealers and inspection centres and the mileage sealed at every entry. " +
  "Your car's story, that nobody can rewrite.";

function pngSize(buf) {
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") throw new Error("not a PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function kuboAdd(apiUrl, auth, bytes, name, type) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/v0/add?pin=true&cid-version=0`, {
    method: "POST",
    headers: auth ? { Authorization: auth } : {},
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`IPFS add ${name}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text.trim().split("\n").pop()).Hash;
}

function image(buf, cid) {
  return { ...pngSize(buf), url: `ipfs://${cid}`, verification: { method: "keccak256(bytes)", data: keccak256(buf) } };
}

function card(icons, covers) {
  return {
    LSP4Metadata: {
      description: DESCRIPTION,
      links: [{ title: "Website", url: "https://cartrace.chainintegrate.it" }],
      icon: icons,
      images: [covers],
      assets: [],
      attributes: [],
    },
  };
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const apiUrl = process.env.IPFS_API_URL;
  const auth = process.env.IPFS_API_AUTH || null;
  if (!dry && !apiUrl) throw new Error("IPFS_API_URL is not set (the Kubo API of ChainIntegrate's node)");

  const files = [...ICONS, ...COVERS].map((name) => {
    const buf = fs.readFileSync(path.join(DIR, name));
    const { width, height } = pngSize(buf);
    if (buf.length > MAX_BYTES) throw new Error(`${name}: ${buf.length} bytes, over ${MAX_BYTES}`);
    if (ICONS.includes(name) && width !== height) throw new Error(`${name}: an icon must be square`);
    return { name, buf };
  });
  for (const f of files) {
    f.cid = dry ? "Qm" + "x".repeat(44) : await kuboAdd(apiUrl, auth, f.buf, f.name, "image/png");
    const { width, height } = pngSize(f.buf);
    console.log(`${f.name}: ${width}x${height}, ${Math.round(f.buf.length / 1024)} KB, ${dry ? "(dry run)" : "ipfs://" + f.cid}`);
  }
  const pick = (names) => files.filter((f) => names.includes(f.name)).map((f) => image(f.buf, f.cid));

  const json = Buffer.from(JSON.stringify(card(pick(ICONS), pick(COVERS)), null, 2));
  if (dry) {
    console.log(json.toString());
    return;
  }
  const cid = await kuboAdd(apiUrl, auth, json, "lsp4-metadata.json", "application/json");
  const url = `ipfs://${cid}`;

  // The public gateway must serve exactly these bytes (it serves only what the node has pinned).
  for (const [name, c, bytes] of [...files.map((f) => [f.name, f.cid, f.buf]), ["card", cid, json]]) {
    try {
      const res = await fetch(GATEWAY + c, { signal: AbortSignal.timeout(30000) });
      const got = Buffer.from(await res.arrayBuffer());
      console.log(`gateway ${name}: ${res.ok && keccak256(got) === keccak256(bytes) ? "ok" : "MISMATCH (" + res.status + ")"}`);
    } catch (e) {
      console.log(`gateway ${name}: not reachable from here (${e.message}); check it from a browser: ${GATEWAY}${c}`);
    }
  }

  console.log("\nCollection card (paste it into the operator page, \"Scheda della collezione\"):");
  console.log(url);
  console.log(`\nJSON hash ${keccak256(json)}\nLSP4Metadata value ${L.encodeVerifiableUri(url, json)}`);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
