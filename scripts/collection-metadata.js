// Uploads the vehicle registry's collection card (LSP4Metadata: description, link, icon, cover image) to
// ChainIntegrate's IPFS node and prints the ipfs:// address to paste into the operator page, which writes
// it on the registry from ChainIntegrate's Universal Profile. Run where the node's API is reachable (the
// production server):
//
//   IPFS_API_URL=http://<node>:5001 [IPFS_API_AUTH="Basic …"] node scripts/collection-metadata.js
//
// --dry-run builds and prints the JSON without uploading. The images are tools/lsp4/ (the site's logo
// and link-sharing image). Every file is pinned; the JSON's hash is the one the operator page checks.
"use strict";
const fs = require("fs");
const path = require("path");
const { keccak256 } = require("ethers");
const L = require("../site/ops/lsp");

const GATEWAY = "https://ipfs.chainintegrate.it/ipfs/";
const DIR = path.join(__dirname, "..", "tools", "lsp4");
const FILES = { icon: "icon-512.png", cover: "cover-1200x630.png" };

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

function card(icon, cover) {
  return {
    LSP4Metadata: {
      description: DESCRIPTION,
      links: [{ title: "Website", url: "https://cartrace.chainintegrate.it" }],
      icon: [icon],
      images: [[cover]],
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

  const bufs = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(path.join(DIR, f))]));
  const cids = {};
  for (const [k, f] of Object.entries(FILES)) {
    cids[k] = dry ? "Qm" + "x".repeat(44) : await kuboAdd(apiUrl, auth, bufs[k], f, "image/png");
    console.log(`${f}: ${dry ? "(dry run)" : "ipfs://" + cids[k]}`);
  }

  const json = Buffer.from(JSON.stringify(card(image(bufs.icon, cids.icon), image(bufs.cover, cids.cover)), null, 2));
  if (dry) {
    console.log(json.toString());
    return;
  }
  const cid = await kuboAdd(apiUrl, auth, json, "lsp4-metadata.json", "application/json");
  const url = `ipfs://${cid}`;

  // The public gateway must serve exactly these bytes (it serves only what the node has pinned).
  for (const [name, c, bytes] of [["icon", cids.icon, bufs.icon], ["cover", cids.cover, bufs.cover], ["card", cid, json]]) {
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
