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

module.exports = { buildOperator, configFromDeployment };
