# Third-party notices

This project uses the following third-party components. Each remains under its own license; the full
license texts are in the packages themselves (`node_modules/<package>/LICENSE` after `npm install`) or,
for the files served by the site, next to them.

## Contracts

| Component | Version | Use | License |
|---|---|---|---|
| `@lukso/lsp8-contracts` | 0.18.1 | LSP8 identifiable digital asset (vehicle registry, business registers) | Apache-2.0 |
| `@lukso/lsp4-contracts` | 0.17.3 | LSP4 constants | Apache-2.0 |
| `@openzeppelin/contracts` | 4.9.6 | Clones, Ownable, ECDSA, SignatureChecker (ERC-1271) | MIT |
| `@openzeppelin/contracts-upgradeable` | 4.9.6 | EIP-712 for clones | MIT |

## Site (served from `frontend/`)

| Component | Version | Use | License |
|---|---|---|---|
| `ethers` (`frontend/vendor/`) | 6.13.4 | Encoding, signatures | MIT |
| `@erc725/erc725.js` (`frontend/vendor/`, bundled with its dependencies) | 0.28.2 | LSP2 encoding | Apache-2.0 |
| Oswald, Inter, JetBrains Mono (`frontend/fonts/`, from `@fontsource`) | 5.3.0 | Fonts | SIL OFL 1.1 (`frontend/fonts/LICENSE-*`) |

## Backend

| Component | Version | Use | License |
|---|---|---|---|
| `express` | 4.22.x | HTTP server | MIT |
| `multer` | 2.x | File uploads | MIT |
| `express-rate-limit` | 7.x | Rate limits | MIT |
| `cors` | 2.8.x | CORS | MIT |
| `dotenv` | 16.x | Configuration | BSD-2-Clause |
| `ethers` | 6.x | Signatures, RPC | MIT |

## Development tools

| Component | Version | Use | License |
|---|---|---|---|
| `hardhat`, `@nomicfoundation/hardhat-toolbox` | 2.x, 5.x | Compilation, tests | MIT |
| `solc` | 0.8.28 | Solidity compiler (solc-js) | MIT |
| `jsdom`, `esbuild` | 26.x, 0.28.x | Frontend tests, vendoring | MIT |
| Playwright / Chromium | as installed | End-to-end tests | Apache-2.0 / BSD-3-Clause |
| LUKSO contracts' bytecode (`test/fixtures/lukso-contracts.json`, from `@lukso/lsp-smart-contracts` 0.14.0 and `@lukso/lsp23-contracts` 0.15.0, as copied from up-onboarding) | 0.14.0 | Real accounts in the contract tests; not deployed | Apache-2.0 |
