// Bundles the operator page (site/ops) with esbuild: site/ops/operator.js with ethers and its configuration
// (the contracts of deployments/<network>.json, or the one given) into <outDir>/assets/operator.js, and
// site/ops/operator.html into <outDir>/operator.html. Used by scripts/build-site.js and by test-site/.
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

const OPS = path.join(__dirname, "..", "site", "ops");

function configFromDeployment(file) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  return {
    // ChainIntegrate's node through CarTrace's /api/rpc (same origin): the node's key never reaches the page.
    rpc: "/api/rpc",
    chainId: d.chainId,
    factory: d.serviceRegistryFactory,
    vehicleRegistry: d.vehicleRegistry,
    deployBlock: d.deployBlock || 0,
    ipfsGateway: "https://ipfs.chainintegrate.it",
  };
}

async function buildOperator({ config, outDir }) {
  for (const k of ["rpc", "chainId", "factory", "vehicleRegistry"]) if (config[k] === undefined) throw new Error(`operator config: ${k} missing`);
  fs.mkdirSync(path.join(outDir, "assets"), { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(OPS, "operator.js")],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["chrome110", "firefox110", "safari16"],
    outfile: path.join(outDir, "assets", "operator.js"),
    legalComments: "none",
    logLevel: "warning",
    plugins: [{
      name: "operator-config",
      setup(b) {
        b.onResolve({ filter: /^\.\/config\.json$/ }, () => ({ path: "config", namespace: "operator-config" }));
        b.onLoad({ filter: /.*/, namespace: "operator-config" }, () => ({ contents: JSON.stringify(config), loader: "json" }));
      },
    }],
  });
  fs.copyFileSync(path.join(OPS, "operator.html"), path.join(outDir, "operator.html"));
  return { rpc: config.rpc, ipfs: new URL(config.ipfsGateway || "https://ipfs.chainintegrate.it").origin };
}

/**
 * The owners' space (site/app): site/app/app.js with ethers, site/lib/crypto.js and its configuration (the vehicle
 * registry, its first block, the reading service and the files' gateway) into <outDir>/assets/app.js, and
 * site/app/index.html into <outDir>/app/index.html.
 */
async function buildApp({ config, outDir }) {
  for (const k of ["rpc", "chainId", "vehicleRegistry"]) if (config[k] === undefined) throw new Error(`app config: ${k} missing`);
  const APP = path.join(__dirname, "..", "site", "app");
  fs.mkdirSync(path.join(outDir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "app"), { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(APP, "app.js")],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["chrome110", "firefox110", "safari16"],
    outfile: path.join(outDir, "assets", "app.js"),
    legalComments: "none",
    logLevel: "warning",
    plugins: [{
      // ethers' build for browsers holds the English word list only; the recovery code is Italian or English.
      name: "all-word-lists",
      setup(b) {
        b.onResolve({ filter: /^\.\/wordlists(-browser)?\.js$/ }, (args) =>
          /[\\/]ethers[\\/]lib\.(esm|commonjs)[\\/]wordlists$/.test(args.resolveDir) ? { path: path.join(args.resolveDir, "wordlists.js") } : undefined);
      },
    }, {
      name: "app-config",
      setup(b) {
        b.onResolve({ filter: /^\.\/config\.json$/ }, () => ({ path: "config", namespace: "app-config" }));
        b.onLoad({ filter: /.*/, namespace: "app-config" }, () => ({ contents: JSON.stringify(config), loader: "json" }));
      },
    }],
  });
  fs.copyFileSync(path.join(APP, "index.html"), path.join(outDir, "app", "index.html"));
}

module.exports = { buildOperator, buildApp, configFromDeployment };
