# MyCarBook Service

Vehicle history on LUKSO for owners and the whole automotive chain: a free personal logbook, plus
attested service records from workshops, body shops, dealers and manufacturers, each working in its
own register. Access through the ChainIntegrate Account; personal data encrypted on ChainIntegrate's
IPFS node and shared only with the owner's consent.

> **Status.** This repository starts as a copy of [MyCarBook](https://github.com/ChainIntegrate/MyCarBook)
> (full history up to November 2026), the personal logbook live on LUKSO mainnet. Everything below
> describes that starting point, **MyCarBook V2**, as it runs today. The design of the new version
> is being written in `docs/DESIGN.md`.

**Live (V2)**: https://mycarbook.chainintegrate.it

**The new version is CarTrace**, at https://cartrace.chainintegrate.it (home page online since
12 December 2026). Its contracts are on LUKSO mainnet (`deployments/luksoMainnet.json`); the pages are
listed below. MyCarBook V2 stays where it is.

## CarTrace: the pages

Everything is served from `cartrace.chainintegrate.it`, one site with one certificate and one
Content-Security-Policy, as GasTrace (`tools/nginx/cartrace.chainintegrate.it.conf`).

**Rule for every page a client sees**: no technical words. Nothing says blockchain, token, wallet,
LUKSO and the like; the words are "sealed archive", "the car's record", "certified", "signed service"
(the vocabulary is in `site/strings.js`). `scripts/build-site.js` refuses a page that breaks the rule.
Only ChainIntegrate's internal pages (section E) may use technical words: they are not linked and not
indexed.

Status: **online**, **next** (the order of the work), **later**. The whole plan, stage by stage: [docs/ROADMAP.md](docs/ROADMAP.md).

### A. Public site (static, Italian at `/`, English at `/en/`)

| Page | For | What it does | Status |
|---|---|---|---|
| `/` · `/en/` Home | everyone | What CarTrace is; how it works (dealer, workshop, sealed mileage, sale); the ChainIntegrate Account in three steps; private owners; businesses; privacy; CarTrace on the phone (the ChainIntegrate Account app for Android); security; invitation and activation by e-mail; links to the owners' space and the guide | online |
| `/guida.html` Guide | owners (businesses later) | Step by step for private owners (`site/guide.js`): the account and its devices, the logbook's key and recovery code, adding a car, entries with photos, correcting the details, statistics, selling and receiving, the phone, lost password or phone. Later: pictures, sharing the story, and the businesses' part (activation, staff phones, records, certified cars) | online (owners) |
| `/privacy.html` Privacy notice | everyone | The service's notice in plain words: what is sealed, what is encrypted, what is never published; roles (owner, businesses, ChainIntegrate); rights and the limits of erasure (`docs/DESIGN.md` §9, §5.5) | done: `site/legal.js` (17 Dec 2026) |
| `/termini.html` Terms of service | everyone | Free logbook for personal use, up to 10 cars, by invitation; business registers and their yearly renewal; files kept as long as the service exists; suspension | done: `site/legal.js` (17 Dec 2026) |

### B. The owners' app (`/app/`, mobile-first, with the ChainIntegrate Account)

Sign-in with the account (a sign-in session, `docs/DESIGN.md` §11.3), then every operation confirmed in
the account's own window. Private owners: free, up to 10 cars. The logbook key (password and 24-word recovery
code, §5.6) is made at the first visit and opened on each device with the password.

| Page | What it does | Status |
|---|---|---|
| Sign-in | Finds the account; opens the session | done (`site/app/`, test `test-site/app.e2e.js`) |
| My cars | The cars in the account (up to 10); cars offered to me, to accept | done, with the cars offered to me |
| Add a car | The VIN becomes an anonymous code through the service; if the car already has a certified record, the app says so and explains how to receive it | done |
| The car's record | Its story: services signed by businesses, my own entries, sealed mileage, the certified badge; records still locked ("3 services at 2 businesses") and how to unlock them (§5.3) | done: story with sealed mileage checked, roll-back flagged; certified, replaced, disputed status. Locked records (§5.3): with the business area |
| New entry | Fuel, own work, mileage, a photo or a document, encrypted before it is stored | done: photos re-encoded and encrypted on the device (at most 3; PDF documents: open point, `docs/DESIGN.md` §12) |
| Sell or hand over | Offer the car to an account; choose which personal entries go with it; cancel the offer | done: offer with or without my entries (a new key for the details), cancel, cars offered to me, receive; from an administrator computer or phone |
| Insurance, road tax, deadlines | Entries of their own; a box with insurance, road tax, inspection and next service; a calendar file; the policy never goes to a buyer (`docs/DESIGN.md` §5.8) | done (`test-site/logbook.e2e.js`) |
| Corrections | An entry or the details corrected with a reason: the original stays visible, only the corrected value counts | done |
| The story as a PDF | Made on the device, whole or without costs, notes, photos and insurance | done |
| Share the story | A share link (whole story, a period, without amounts or documents) for a buyer, an appraiser, an insurer | later |
| Ask for validation | A dealer or an inspection centre checks the car and records a signed inspection with the mileage sealed: the owner's data, declared until then, is confirmed | later, with the Android app |
| Delete my data | Destroys the car's key on the owner's devices and unpins the files (§5.5) | later |

### C. The shared story (`/storia/`, any browser, no account)

| Page | What it does | Status |
|---|---|---|
| Shared story | Opens a share link (the key stays in the part of the address the browser never sends); checks every entry against the sealed archive before showing it | later |

### D. The business area (`/azienda/`, the business's ChainIntegrate Account)

Levels, records made of blocks and the proof of a level (TankTrace's requests): [docs/BUSINESS-AREA.md](docs/BUSINESS-AREA.md), a proposal of 22 December 2026.

The register is created by ChainIntegrate after the activation request; the business owner signs in
with an administrator computer of its account and makes the data key at the first sign-in.

| Page | What it does | Status |
|---|---|---|
| Activation request | A ready-made e-mail (name, role, account), as GasTrace | next |
| First sign-in | Data password and recovery code; the register's data key is made here, never by ChainIntegrate | next |
| Overview | Role, authorization end date, reminders before it ends | next |
| Staff phones | Authorize a phone (set-up QR code), name it, remove it; cancel signatures not yet sent | next |
| Services | List and search; record a service from the browser; correct one (owner only) | next |
| Handing over to owners | Hand a record's key to the car's holder; confirm past records for an owner's claim (§5.3) | next |
| Certified cars | Dealers and manufacturers: issue a car's certified record and offer it to the customer | next |
| Settings | Register handover to another account (3 days), export of the data | later |

**Staff phones**: the workshop app for Android (GasTrace's model: phone key as the register's operator,
VIN scanning, offline queue). Until it exists, staff record from the business area in a browser.

### E. ChainIntegrate only (not linked, not indexed)

Signed with ChainIntegrate's Universal Profile in LUKSO's own extension or UP Wallet, as GasTrace's
operator page; the ChainIntegrate Account extension never signs ChainIntegrate's own administration.

| Page | What it does | Status |
|---|---|---|
| `/operator.html` Operator | Registers list; create a register (account, role, name, symbol, end date); renew or end; `LSP12IssuedAssets[]` on the profile; arbiter; add a factory (new version of the registers); the vehicle registry's collection card (`LSP4Metadata`: icon and cover from `tools/lsp4/`, uploaded to ChainIntegrate's IPFS node by `scripts/collection-metadata.js`) | done: `site/ops/`, bundled by `npm run build:site`; browser test `npm run test:site` |
| `/arbitro.html` Arbiter | Vehicles in conflict and contested records; decide a status, choose the certified record, with the reference of the decision | later |

### F. Not pages

| Path | What it is | Status |
|---|---|---|
| `/api/` | Backend (`api/`): sign-in session for ChainIntegrate Accounts (checked with the account service), the VIN's anonymous code, encrypted uploads to ChainIntegrate's node, the owners' logbook keys (`/api/keys`, stored but never opened), the 10-car limit; businesses (administrator of an active register) and their staff phones (`docs/DESIGN.md` §7) | done: `api/README.md`; tests `test/api/`. Needs the extension catalog's entry (sign-in statement) before the pages can use it |
| `/relay/` | Relayer of the business registers (`relay/`, its own key): records, record keys, certified cars, staff phones, handovers; simulates, limits per register and per day, refuses ended registers, handover and low-balance e-mails | done: `relay/README.md`; tests `test/relay/` |
| ChainIntegrate Account app (Android) | The extension on the phone, for owners; in up-onboarding, its own track | later |
| Extension catalog | CarTrace's entry in up-onboarding's `shared/catalog.js` (site, sign-in statement, operations in plain words) | next |

## Layout

```
├── contracts/
│   ├── MyCarBook.sol         — v1, historical, no longer used by the frontend
│   └── MyCarBookV2.sol       — v2, DEPLOYED and IN USE on testnet and mainnet
├── scripts/
│   ├── deploy.js             — v1 deployment
│   └── deploy-v2.js          — v2 deployment
├── site/                     — CarTrace's public site: src/ (pages), strings.js (IT/EN words),
│                               www/ (built by scripts/build-site.js, served by nginx), og/ (sharing image)
├── tools/nginx/              — cartrace.chainintegrate.it site file
├── relay/                    — CarTrace's /relay/ (businesses' signed operations, own key): relay/README.md
├── api/                      — CarTrace's /api/ (sessions, VIN code, encrypted uploads): api/README.md
├── backend/
│   ├── server.js             — start-up; logic in lib/ (app, auth, files, schema)
│   ├── lib/                  — pinning to ChainIntegrate's IPFS node, with an ERC-1271
│   │                           signature bound to the content; CID collection and pin operations
│   ├── scripts/              — check-pins (check / re-pin / orphans), CAR backup
│   ├── test/                 — backend negative tests (node --test)
│   ├── allowed-addresses.json — manual list of addresses allowed to add a vehicle photo
│   │                           (NOT committed, lives only on the server — see .gitignore)
│   └── allowed-addresses.example.json
├── deploy/                   — Nginx vhost and security headers (CSP), systemd units
├── docs/                     — AUDIT.md (status of each finding), OPERATIONS.md, PRIVACY.md
├── tests/                    — frontend (jsdom) and end-to-end tests (Chromium + Nginx)
└── frontend/
    ├── index.html            — public UI, vanilla JS (js/app.js), mobile-first, EN/IT
    ├── privacy.html          — privacy policy (IT/EN)
    ├── js/, css/             — code and styles (no inline script or style: CSP)
    ├── vendor/, fonts/       — ethers, erc725.js and fonts served locally (SHA256SUMS)
    ├── admin-collection.html — admin page (contract owner): collection metadata and the
    │                           image of a single tokenId
    └── config.js             — contract addresses per network, ABI
```

## Current state (V2)

**MyCarBookV2 is the contract in use, deployed and verified on both networks**:
- Testnet (4201): `0xcf1e38bB8aB96B5b0100Af55dC7E7eF9D2e2DE60`
- Mainnet (42): `0x24e9cd569AC99B6DF47CA767508cF63105318195`

`MyCarBook.sol` (v1) stays in the repository for reference only; the frontend no longer uses it.

### What V2 adds to v1

- **Mileage fix**: `logIntervention` updates `vehicleInfo.km` only when the new value is higher than
  the highest recorded, so a backdated entry with a lower mileage never moves the odometer back.
- **`categoryFlags`** (a `uint8` bitmask) on every entry; categories can be combined:
  `CATEGORY_MECHANICAL=1`, `CATEGORY_BODYWORK=2`, `CATEGORY_TIRES=4`, `CATEGORY_ELECTRICAL=8`,
  `CATEGORY_CLEANING=16`, `CATEGORY_OTHER=32`.
- **Document attached to an entry**: an on-chain hash was considered and **dropped** (too "certified"
  for the project's purpose). Adopted instead, as a convenience with no hash: the IPFS link is appended
  to the `description` with a `[doc:ipfs://...]` marker, which the UI recognises and shows as a link.
  No dedicated field in the contract.

### Gated uploads and storage

> Updated after the audit of 4 November 2026: see [docs/AUDIT.md](docs/AUDIT.md).

Every call to `/api/pin-file` and `/api/pin-json` needs an **ERC-1271 signature**, checked by the
backend before it pins anything:

1. The frontend signs, with the connected Universal Profile, a message holding the domain, the
   `purpose`, the address, the network, the **SHA-256 fingerprint of the file or JSON**, a random
   nonce and the time: one more confirmation in the UP, besides the transaction.
2. The backend checks the signature with `isValidSignature` (ERC-1271) on the caller's UP: valid for
   5 minutes, **once**, for that content only, on mainnet only (chainId 42).
3. Only then it checks the permission for the `purpose`:
   - `metadata` (`/api/pin-json`, mint) → any UP, JSON with a strict schema
   - `photo` → the manual list **or** tier Bronze and above
   - `document` → tier Gold
   - `admin` → the owner UP (`ADMIN_UP_ADDRESS`); `ADMIN_SIGNER_ADDRESS=any` accepts any of its
     controllers with the SIGN permission, an address restricts it to one key (from `.env`)

The file type comes from its bytes (JPEG/PNG/WebP, PDF for documents only); photos must arrive without
EXIF (the app re-encodes them). Rate limit per real IP (`trust proxy` loopback behind Nginx).

**Storage**: moved from Pinata to [ChainIntegrate's IPFS node](https://ipfs.chainintegrate.it) (Kubo,
dedicated server, `Gateway.NoFetch=true`: it serves only content pinned by ChainIntegrate). The pinning
API (`:5001`) is reachable only from the production server's IP (network allow-list; `IPFS_API_AUTH` is
supported too). The files pinned earlier on Pinata were re-pinned on the node on 16 November 2026, and
a daily check re-pins anything missing (MCB-17); LUKSO's gateway stays as a fallback.

### Tier-based features, through ChainIntegrate Membership

Three UI features are unlocked by the tier held in
[ChainIntegrate Membership](https://github.com/ChainIntegrate/chainintegrate-membership) (read on-chain
with `tierOf(address)`, no manual sync). Each tier includes the ones below:

| Tier | Indicative price | Unlocks |
|---|---|---|
| Bronze | ~50 LYX | Vehicle photo at mint |
| Silver | ~200 LYX | + Service categories (check boxes) |
| Gold | 500 LYX | + A document attached to an entry |

Prices are neither applied nor checked by the contract (the membership mint is `onlyOwner`, handled by
hand by ChainIntegrate after an off-chain payment): an operating convention, not written in the code.

The **vehicle photo** has a second way in, independent of the membership: being listed in
`backend/allowed-addresses.json` (manual list, historical, kept for compatibility).

The new version replaces the membership with the ChainIntegrate Account and a service authorization
(see `docs/DESIGN.md`).

### Self-service paid mint (considered, not implemented)

A fully self-service membership mint/upgrade (the user pays in LYX, the contract mints or upgrades by
itself) was considered. Not possible without a new deployment: mint and upgrade are `onlyOwner`, and
`Ownable` allows a single owner, so handing ownership to an operating key in the backend would have
taken the manual management away from ChainIntegrate's own UP. Decided **not** to proceed.

- **Image of a single tokenId after the mint**: handled by `admin-collection.html` (its own section);
  only the contract owner can do it (`setDataForTokenId` is `onlyOwner`). The page merges with the
  existing metadata, but the contract lets the owner replace the whole record of any vehicle, and the
  vehicle's owner cannot correct it alone (MCB-04: an accepted limit of V2).
- **Collection metadata** (icon, banner, description, shown on universaleverything.io at collection
  level): same page, separate section. Set on **both** networks.
- **Translations**: the UI's static texts and the labels of the on-chain `attributes` (Brand / Model /
  Trim / Plate / VIN, always stored in English) are translated on screen by the active language; the
  on-chain data stays unchanged.
- **Branding**: logo, favicon, banner, generated with an external AI tool.

## Design notes

- Fonts: Oswald (display, printed headings), Inter (body), JetBrains Mono (mileage, dates, amounts:
  odometer-like readability).
- Palette: petrol black with brass (`--brass`) as the only accent, engine green for positive states.
- Signature element: each entry is drawn as a logbook "stamp" (a dashed round badge with the date).
- `erc725.js` is an ESM bundle built locally (`frontend/vendor/`, `cd tests && npm run vendor`), no
  longer from esm.sh: the CSP allows only code served by the site.
- The contract owner (branding, metadata) and the deployer (who pays the gas) are always separate
  addresses, on both networks.

## Not implemented in V2 (deliberately)

- Self-service paid membership mint/upgrade (see above).
- No encryption of any data: an explicit V2 choice, consistent with resale use (a history a future
  buyer can check). The new version changes this: see `docs/DESIGN.md`.

## Tests

```
npm ci && npm test                    # MyCarBook Service contracts (Hardhat)
cd backend && npm ci && npm test      # backend: signature, schema, files, rate limit, IPFS pins
cd tests && npm ci && npm test        # frontend (jsdom) + end-to-end (Chromium, real Nginx)
```

## Licence

All rights reserved: see [LICENSE](LICENSE). Third-party components keep their own licences:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The V2 code inherited from MyCarBook is part of this
repository under the same terms.
