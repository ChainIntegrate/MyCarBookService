# Design — MyCarBook Service

Status: **draft, before any code** (17 November 2026; decisions confirmed on 18 November 2026). It records the decisions taken so far and the
points still open. The current product, **MyCarBook V2** (live on LUKSO mainnet), is described in the
[README](../README.md) and its audit in [AUDIT.md](AUDIT.md); this document is about the next version.

## 1. The problem

A car's history is scattered: paper logbooks get lost, workshops keep their own records, dealers and
manufacturers have theirs, and a buyer cannot tell what is true. MyCarBook V2 solved part of it for the
owner (a personal logbook on-chain), but with three limits accepted in its audit:

- the history is **self-declared**: nobody attests it, and a dishonest seller can start a clean
  history for the same car (MCB-12);
- identifying data (plate, VIN) and descriptions are **public and permanent** (MCB-05);
- the contract's owner can rewrite any vehicle's record, and the owner of the car cannot correct it
  (MCB-04).

MyCarBook Service keeps the free personal logbook and adds what makes a history worth something at
resale: **records attested by the people who work on the car** (workshops, body shops, tyre shops,
dealers, manufacturers), private by default and shown with the owner's consent.

It must work whichever side adopts it first: a single owner, a workshop on its own, a dealer network
or a fleet. It is a product that may be sold or white-labelled.

## 2. Principles

- **Two kinds of entry, never confused.** "Declared by the owner" and "recorded by a verified
  business" are different things, shown differently, stored in different contracts.
- **One way in.** People and businesses use the **ChainIntegrate Account** (up-onboarding): a
  Universal Profile that belongs to them, created with an invitation code, with ChainIntegrate paying
  the operations. Nobody needs LYX, a crypto wallet or crypto words.
- **One register per business**, as in GasTrace: ChainIntegrate creates it through a factory; the
  register belongs to the business; ChainIntegrate has no power inside it.
- **Proofs on-chain, personal data off it.** The chain holds identifiers that reveal nothing,
  fingerprints, dates and who attested what. Plate, VIN, descriptions, amounts, documents and photos are
  encrypted, on ChainIntegrate's IPFS node, and readable only by whoever holds the key.
- **The platform is the value, not a lock.** The contracts are open: anyone may call them, from
  Blockscout too. What a business or a person pays for is the platform: the app, the files on
  ChainIntegrate's node, the vehicle identifier, the attestations, sharing, the relayer.
- **Usable from a phone.** Owners and workshop staff mostly have a phone in hand (section 8).
- **Fixes of the V2 audit built in**, not added later: signed and single-use uploads, strict schemas,
  CSP, no inline code, files checked by their bytes, no owner power over records.

## 3. Who does what, and what it costs

| Who | With what | Does | Price |
|---|---|---|---|
| **An owner** (private person) | ChainIntegrate Account (extension, or phone — section 8) | Registers up to **10 vehicles**, keeps a personal logbook, sees the attested records of their cars, shares the history with a buyer, transfers the car | **First price**: the invitation code for the account. The logbook itself is free. |
| **A business** (workshop, body shop, tyre shop, dealer, manufacturer, fleet) | Its ChainIntegrate Account (owner of its register) and the business panel | Records services and inspections on vehicles; a dealer or manufacturer may also issue the vehicle token; manages its staff | **Second price**: the **MyCarBook Service authorization**, i.e. ChainIntegrate creates its register. Optional plans (storage, statistics, volumes, API) are limits of the service, not of the contract. |
| **A business's staff** | A phone (or computer) key, authorized by the business | Records services for the business | Included in the business's authorization |
| **A buyer, an appraiser, an insurer** | A share link (no account needed) | Reads what the owner chose to show, checks it against the chain | Free |
| **The relayer** | ChainIntegrate's server | Checks and sends signed operations, pays the gas, applies limits and suspensions | — |
| **ChainIntegrate** | Its Universal Profile (factory owner), the account service, the backend | Creates business registers, computes vehicle identifiers, pins files, verifies businesses | — |

The ChainIntegrate Membership used by V2 is **not used** by the new version: the account and the
service authorization replace it.

### 3.1 Open contracts, limits on the platform (decision of 17 November 2026)

- Anyone can create vehicles on the vehicle contract, directly, paying their own gas. Nothing is lost:
  such a vehicle has no identifier issued by ChainIntegrate (section 4.1), no files on ChainIntegrate's
  node, no attestations, and the app shows it as **not verified**.
- The **10 vehicles per account** limit is applied by the platform (backend and relayer), not by the
  contract, where it could be bypassed with free new addresses.
- The backend pins files only for ChainIntegrate Accounts (checked with the account service) and within
  the limits; the relayer pays only for them.
- Terms of service: the free logbook is for personal use. On abuse, ChainIntegrate stops serving the
  account (relayer and backend), without touching its data.

### 3.2 Business registers (decision of 17 November 2026)

- One register per business (not per network). A dealer network with several sites is one register per
  company, each site's staff as operators; a network-level view is a service feature.
- The business's **role** (workshop, body shop, tyre shop, dealer, manufacturer, fleet, inspection
  centre…) is written when the register is created and is public: it is what gives an attestation its
  weight.
- **Authorization until a date** (decision of 8 December 2026, section 11.4): the factory records, per
  register, the date the authorization runs until; ChainIntegrate moves it at each renewal. Past it the
  register is inactive by itself: no new record (refused by the contract), no vehicle issuance, the
  relayer and the backend stop serving it. Its records stay, and the explorer shows "authorization ended
  on…". As in GasTrace, ChainIntegrate can stop a register's new writes, never change what is inside it.
- A register is an on-chain contract, not a web domain: one site and one app serve every register. A
  white-label customer may get its own sub-domain pointing to the same app with its branding.

## 4. Data

### 4.1 Vehicle identity

- **The VIN is never on-chain, not even hashed.** `keccak256(VIN)` can be reversed by trial: for a known
  make, model and year only the plant and serial number are unknown, a few million candidates; and the
  VIN is printed on the windscreen and in used-car ads. With a plain hash, anyone knowing a VIN would
  read that car's history forever.
- On-chain the vehicle is a **`vehicleId`**: an opaque identifier computed by ChainIntegrate's service,
  `HMAC-SHA256(serviceKey, normalised VIN)` (normalised: upper case, no spaces, the 17 VIN characters,
  check digit verified where it applies). Same VIN, same `vehicleId`, for every business and owner, so
  records aggregate; without the service key, nobody can go from a VIN to a history.
- The service computes a `vehicleId` only for authenticated platform users and rate-limits it, so that
  the service itself cannot be used as an oracle to enumerate VINs.
- The **plate** is never stored as an identifier (it changes and identifies the owner through the
  public vehicle register); it may be stored, encrypted, as data of the vehicle.
- The service key is a critical secret: kept off the code, backed up off the server, rotation planned
  (an old `vehicleId` stays valid; a new one would need a mapping, see section 10).

### 4.2 The vehicle token (personal side)

- One LSP8 token per vehicle in the **vehicle registry**, held by the current owner's account.
- Issued by anyone: the owner, or a dealer or manufacturer (from their register's account). The token
  records **who issued it and with which role**; one issued by a verified dealer or manufacturer counts
  more than one created by a private person.
- **One verified vehicle per `vehicleId`** (decision of 18 November 2026). A private token does not
  lock the VIN:
  - a token issued by a **verified business** (a register of the factory) on the same `vehicleId`
    supersedes the private ones **automatically**; the private token is marked "superseded" in the
    history, not deleted;
  - between private people (or when a business got the VIN wrong), **ChainIntegrate decides** after a
    check (e.g. the registration document), with a dedicated **arbiter key**: it can mark a token as
    superseded or restore it, and each decision stays in the history. It has no access to any data;
  - a token issued by a verified business cannot be displaced by a private one;
  - **two verified tokens on the same `vehicleId`**: the second is accepted but marked **"in
    conflict"**, both are shown until ChainIntegrate resolves it with the arbiter key. Rare enough not to
    justify an automatic rule that could be wrong.
- **Transfer in two steps** (offer, accept): no more vehicles pushed into someone else's account (V2
  MCB-11).
- **No owner power over records.** The contract owner cannot rewrite a vehicle's data (V2 MCB-04). The
  vehicle's owner can update their own (encrypted) vehicle record; each version stays in the history.
- Registration date, ownership date and starting mileage are part of the encrypted record, not public
  storage.

### 4.3 Owner entries (personal logbook)

- What V2 has, all encrypted: date, mileage, categories (same bitmask values as V2), amount,
  description, attached document.
- On-chain: the `vehicleId`, a fingerprint of the encrypted entry, the time, the owner's account and a
  **mileage commitment** (section 4.7).
- Mileage: whole numbers up to 2,000,000; a large jump needs an explicit confirmation (as in V2).

### 4.4 Professional records (business side)

- **One record = one LSP8 token in the business's register**, held by the business and **not
  transferable**: it is the business's professional receipt and does not follow the car at resale (the
  history does, through the `vehicleId`).
- On-chain: `vehicleId`, the business (its register), who signed (the operator), the date, a
  fingerprint of the encrypted content and a **mileage commitment** (section 4.7).
- Encrypted (record key, section 5): mileage read, categories, description, parts, amount, documents,
  photos.
- **Adoption the other way round**: a business records services on a `vehicleId` even when the car's
  owner is not on MyCarBook. The records are there, encrypted, and become readable by the owner when
  they claim the vehicle (section 5.3).
- **Mileage readings**: a reading lower than an earlier attested one is not refused but **flagged** by
  the app when the history is shown (odometer roll-back is what buyers fear most); see section 4.7.
- Corrections: a record is never changed; a correcting record refers to the one it replaces (as
  GasTrace's planned "Correct" and Supplier's `supersedes`).

### 4.5 Files

- On ChainIntegrate's IPFS node only, pinned by the backend: vehicle records, entries and records
  (encrypted JSON), photos and documents (encrypted).
- Photos re-encoded in the browser or app (no EXIF/GPS) before encryption; PDFs: see open points.
- Every upload signed by the account (content fingerprint, single-use nonce, domain, network), strict
  schema, type checked by its bytes: the V2 fixes, reused.

### 4.6 What the chain reveals (after the decisions of 18 November 2026)

Even with everything encrypted, public metadata says something. It must be listed in the privacy
policy and in "How it works":

- that a `vehicleId` exists, how many entries and records it has and when;
- which business recorded something on it, and its role (a workshop's customer base is visible as a
  list of opaque identifiers and dates);
- which account holds a vehicle token (the account may carry a name and picture);
- not the mileage, not the categories (both encrypted; on-chain only a commitment, section 4.7).

Mitigations to evaluate: an owner may hold vehicles in an address separate from their main profile;
batching. As in GasTrace §4.5, they are documented first and implemented if needed.

### 4.7 Mileage commitments (decision of 18 November 2026)

Mileage and categories are encrypted, but the mileage must stay checkable: it is the anti-fraud value
of the history.

- Each entry and record carries on-chain `keccak256(km, salt)`, where `salt` is a random value kept
  with the encrypted content. Nobody can read the mileage from the chain (a random salt makes guessing
  useless).
- Whoever receives the history (the owner, a buyer or appraiser through a share) gets `km` and `salt`
  with the content and checks that the mileage shown is exactly the one committed that day, by that
  business, in that transaction: it cannot be changed afterwards, not even by the business.
- The **roll-back check** is done by the app when the history is shown, with all values in clear and
  all commitments verified: a reading lower than an earlier attested one is flagged, with the dates and
  businesses involved.
- Categories: encrypted, no commitment needed (they are part of the content's fingerprint). What kind
  of work a car had (e.g. bodywork after an accident) is for the owner to decide whether to show.
- Aggregate statistics (for businesses, for selling the product) are computed by the service from data
  shared with it, never read from the chain.

## 5. Encryption and sharing

Built on what Supplier Trust Registry and GasTrace already do (encrypted JSON on IPFS, data keys,
single-use share keys).

### 5.1 Keys

- **Vehicle key**: one symmetric key per vehicle, created by the owner's app, used for the owner's
  vehicle record and entries. Wrapped (encrypted) for the owner's account devices.
- **Register data key**: one per business register, as in GasTrace §5; held by the business's
  authorized devices; used for its records.
- **Record key**: each professional record is encrypted with its own key, stored wrapped under the
  register's data key. This lets the business hand over a single record (or all the records of one
  `vehicleId`) without giving its register key.

### 5.2 Who reads what

| Reader | Reads | How |
|---|---|---|
| The owner | their vehicle record and entries; every record any business made on their `vehicleId` | vehicle key; record keys handed over at the claim (5.3) and at each new record while the vehicle is claimed |
| Whoever uses the car (5.7) | the whole story, or only their own entries, as the owner chose | the car's key wrapped for them, or none |
| The business | its own records | register data key |
| Another business | only what the owner shares with it (e.g. the next workshop sees the past services) | a share (5.4) |
| A buyer, appraiser, insurer | what the owner shares | a share link |
| ChainIntegrate | the identifiers and public metadata; **not** the content | holds no data key; it holds the service key for `vehicleId` |

### 5.3 Claiming a vehicle

When an owner registers a vehicle (or receives it), the platform finds the records already made on its
`vehicleId`. The risk: a stranger who knows a VIN registers the car and reads its whole history. Rule
(decision of 18 November 2026):

- **future records**: their keys are handed over automatically to the holder of the **verified**
  vehicle token (section 4.2);
- **past records**: handed over only when one of these holds:
  - the vehicle token was issued by a verified business (e.g. the dealer that sold the car);
  - the business that made the record confirms it from its panel (it has the car in front of it, or
    sees the registration document);
  - the private owner showed the registration document to ChainIntegrate (the same check as the
    arbiter's, section 4.2);
- otherwise the owner sees that records exist ("3 records at 2 businesses", with dates), not their
  content, and the app explains how to unlock them.

### 5.4 Sharing

- A **share link** (Supplier's pattern): a one-time key in the part of the URL the browser never sends
  to a server (`#…`); the shared content is re-encrypted with it; on-chain only a reference and a
  fingerprint, never the key. The reader's page checks everything against the chain before showing it.
- The owner chooses what to share: the whole history, a period, without amounts, without documents.
- At sale, the history goes with the `vehicleId`; the seller's personal entries can be handed over or
  not (the seller's choice); the professional records are re-wrapped for the buyer's vehicle key.

### 5.5 Deletion

Data on the chain cannot be deleted; encrypted content becomes unreadable when its keys are destroyed
(crypto-shredding). The app offers "delete my data": the vehicle key is destroyed on the owner's devices,
files are unpinned from ChainIntegrate's node. Whether this satisfies an erasure request is debated:
the privacy policy says so plainly, and a legal opinion is needed before real use.

### 5.6 The owners' formats (decision of 17 December 2026)

Implemented in `site/lib/crypto.js` (WebCrypto and ethers only: browser, Android WebView and Node alike), tested in
`test/site/crypto.test.js`. Every format carries a version; a new version is added beside the old one, never in its
place, because what is stored cannot be rewritten.

**The owner's logbook key.** The account's devices each have their own key and none can derive a common secret, so
the owner's data has its own key, as a business's register (GasTrace §5):
- a **P-256 key pair** (ECDH), made on the owner's first device; the public key lets others hand keys to the owner
  (a workshop's record key, a seller's car key);
- its private key (PKCS#8) encrypted twice with AES-256-GCM: under a key from the owner's **password** (PBKDF2-SHA256,
  600,000 iterations, 16-byte salt) and under a key from a **recovery code** of 24 words (32 random bytes as a BIP-39
  phrase, Italian or English word list; AES key by HKDF-SHA256 from the 32 bytes);
- the record `{ v: 1, kind: "cartrace-logbook-key", publicKey, created, password: { kdf, iter, salt, iv, ct },
  recovery: { lang, iv, ct } }` (binary fields base64url) is kept by `/api/keys`: CarTrace's server stores only what
  it cannot open, keeps every earlier version (a change of password appends one, the public key never changes), and
  answers the public key to anyone signed in;
- a new device: the password (or the recovery code) opens the private key; nothing is copied between devices.
- on the device, if the owner ticks "keep the logbook open" (decision of 20 December 2026, for the ChainIntegrate
  Account app, whose pages Android may close in the background): the opened private key as a non-extractable
  CryptoKey in IndexedDB, with the account, the public key and an end time 12 hours later, and the form being typed
  (photos included); erased at "Sign out", at the end time, or if the account or the key differ. Never sent.
- Lost password and recovery code: the encrypted contents cannot be opened again; the cars and their public story
  stay.

**The car key.** One AES-256 key per car and **epoch** (`car:1`, `car:2`, …), random, made by the owner's app:
- the car's details (make, model, trim, year, plate, VIN, registration date, how the car came to its owner,
  photo's reference…) and every entry are encrypted with it; `since` is `{ how: "new", date: <registration>, km: 0 }`
  or `{ how: "used", date: <purchase>, km: <km at purchase> }` (decision of 20 December 2026): the owner's distances
  and cost per km start there, and a dealer delivering a new car writes `{ how: "new", date: <delivery>, km }`; a new epoch starts when the owner hands the car over **without** their personal entries, so the
  buyer gets the new epoch's key and not the old one; and **another one at every receipt** (decision of 22 December
  2026), wrapped for the new owner alone, so the seller, who keeps the keys of what was written before, never holds
  the key of what the buyer writes next. A new epoch's name follows every name the car's files use (`car:N+1`).
- it reaches its holders wrapped: ECDH-ES with an ephemeral P-256 key against the recipient's public key, HKDF-SHA256
  (info `cartrace:wrap:v1`, the recipient's key id), AES-256-GCM: `{ kid, epk, iv, ct }` where `kid` is the
  recipient key's id (the first 8 bytes of SHA-256 of its public key, hex).

**The encrypted file** (`/api/files`, purpose `"data"`): `{ v: 1, alg: "A256GCM", kid, iv, ct, keys? }`: `kid` names
the key that opens it (`car:<epoch>`), `ct` the AES-256-GCM encryption of the JSON with the file's associated data
`cartrace:v1:<kid>`, `keys` (only in a car's details) the car key wrapped for its holders (at most 8). Nothing else
travels in clear; `/api/` refuses any other field.

**On the vehicle registry**: `recordRef`/`entryRef` = `ipfs://<cid>` of the file, `contentHash` = keccak256 of the
file's bytes, `kmCommitment` = `keccak256(abi.encodePacked(uint256 km, bytes32 salt))` with the salt inside the
encrypted entry (§4.7).

**Handover**: before `offerTransfer` the seller writes a new version of the car's details (`updateRecord`) whose
`keys` add the buyer (its public key from `/api/keys`), always under a new epoch (28 December 2026). With the entries,
the encrypted details also carry `ring: { "car:N": <key> }`, every key the seller holds, because the story spans one
epoch per owner and per account; without them, no `ring`: the buyer opens the details alone. After `acceptTransfer` the buyer reads the latest details, opens the key, and writes the
details again with its own key alone, without the offer's fields (`offeredTo`, `offeredAt`, `offeredKm`, `ring`).

**Move to another account of the same owner** (28 December 2026): the same two steps, always with the entries. The
offered details also say `offerKind: "move"` and `movedFrom: [<the owner's earlier accounts>]`; the receiving page asks
to confirm that both accounts are theirs, and writes `moved` (when) and `movedFrom` instead of a new `since` and
`received`: the owner's distances and costs go on, and their entries from those accounts are not an earlier owner's.
It is the owner's own declaration, shown as such in the story ("Change of account"); on the registry it is a transfer
like any other. A later sale drops `moved` and `movedFrom`.

### 5.7 People who use a car (29 December 2026)

An owner lets another account add entries to one car, and takes the permission back at any time. Accounts are personal
and never shared. The contracts do not change: `logEntry` is only for the holder, so each entry is sealed by the owner.

- **On the server** (`api/lib/people.js`): for each car, the people (account, `scope`: `story` or `own`, `invited` or
  `active`, an encrypted card with make, model, plate and latest km) and the entries waiting. The holder is read from
  the registry at every request; under another holder everything is erased, so a sale or a move ends every permission.
- **An entry waiting** is encrypted on the author's device with a key of its own (`kid` `pending:<id>`), wrapped for the
  owner and the author; its photos too, kept on the server and never on IPFS, where they could not be deleted. The
  owner's page takes it field by field, makes its photos again, and seals it with the car's key as any entry, adding
  `by: { account, tag }` and `pid` (the waiting entry's id: an entry already in the story is never sealed twice).
- **`own`**: no key of the car. **`story`**: a new version of the details under a new epoch, wrapped for the owner and
  whoever sees the story, with `ring` (5.6) for what came before. Taking someone out: the server first, at once, then a
  new epoch without them. Such versions carry `access` (when), shown as "Access updated".
- **The page checks the wraps** of the latest details against who should hold the key, each time the owner opens the
  car: someone too many (a confirmation not given, an offer cancelled) or missing is shown, with a button to complete.

Limits: what someone could read stays readable for them. "Added by" is vouched for by CarTrace's server (the entry came
from that account's session) and by the owner's confirmation; it is not a signature of the author. The public keys
wrapped for are the server's answer, as in a handover.

Open: the public key is answered by CarTrace's server; a signature of the account binding it (a sign-in-like
statement in the extension's catalog) would let a page check it without trusting the server.

### 5.8 Insurance, deadlines, corrections, the story as a PDF (1 January 2027)

No contract and no server change: everything below is inside the encrypted files, read by the owner's page.

**New fields of an entry** (`site/app/app.js`, `readEntry`): `full` (fuel: a full tank; entries without the field, from
before, count as full), `next: { date?, km? }` (service), `until` (insurance and road tax), `from` and
`ins: { company, policy?, covers? }` (insurance). Insurance and road tax have no reading of their own: their seal repeats
the latest km known on that day, and the page never uses it as a reading.

**The insurance policy's key** (`site/app/entries.js`). A sale with the entries hands over every car key (`ring`, 5.6),
and the policy must not go with them. An insurance entry is therefore, under the car's key, only
`{ kind, date, km, salt, fix?, sealed }`; `sealed` is a second encrypted file (same format) under a key of its own
(`policy:<id>`), wrapped for the owner and for who sees the whole story. Its photos are under that key too. Nothing
outside the encrypted file tells an insurance from another entry.
- Someone let into the story later, or the owner's other account in a move: the new version of the details carries
  `policies`, an encrypted file holding those keys, wrapped for the accounts it is meant for.
- A sale never adds `policies`. The buyer may hold an earlier version of the details that carries one (through `ring`),
  but it is wrapped for others. The buyer sees that there was an insurance entry, with its date, and nothing else.
- Limit: whoever had already been let into the whole story keeps what they could read, also if they then buy the car.

**Deadlines** (`site/app/deadlines.js`): insurance (the owner's own entries only), road tax, inspection (Italian rule, by
the end of the month), next service (date or km, from the latest service only). Worked out on the device: "soon" from 30
days or 1,000 km before. The list of cars reads each car once per session, one at a time, to show them. Whoever sees
only their own entries gets the dates alone, in their encrypted card (`due`). The calendar file is made by the page.

**Corrections**. A correction is a new entry with all its values and `fix: { of, reason, note?, void? }`, where `of` is the
`contentHash` of the entry it corrects. `applyCorrections` puts it in that entry's place: only the latest version counts
(statistics, mileage, deadlines), the earlier ones stay in the story as old → new with the reason. `void` ("entered
twice", "wrong car") takes the entry out of the counts, still visible. A correction holds only if the same owner wrote both
(accounts joined by a move count as one); otherwise it is shown as an entry of its own. The details carry `why` in the new
version, and the story compares each version with the one before.

**The story as a PDF** (`site/app/pdf.js`, no library): whole, or without costs, notes, photos and insurance. Made in the
page and given as a download. In the ChainIntegrate Account app a page's own file is read by the app's script with
`fetch`, so `/app/`'s Content-Security-Policy allows `blob:` in `connect-src` (`tools/nginx/`).

## 6. Contracts

On LUKSO (LSP8, LSP4, ERC-1271 for accounts), Solidity 0.8.x, not upgradeable, verified on LUKSO's
explorer. Package versions and LSP8 constructor aligned to those already used (`MyCarBookV2.sol`,
GasTrace). Where they are deployed first: section 11.2, item 14. Deployed with a **new key** with no permission on ChainIntegrate's
Universal Profile.

### 6.1 `VehicleRegistry` (personal side, open)

- LSP8, one token per vehicle; `mint(vehicleId, issuerRole, recordRef)` open to anyone; issuer and role
  recorded; the platform's notion of "verified" comes from the issuer being a register of the factory.
- `offerTransfer` / `acceptTransfer`; no `force` push.
- `updateRecord(tokenId, recordRef)` only by the token's owner; versions kept as events.
- `logEntry(tokenId, entryRef, kmCommitment)` only by the token's owner.
- **Precedence** (section 4.2): minting a token whose issuer is a register of the factory on a
  `vehicleId` with private tokens marks them "superseded" in the same transaction; a second verified
  token on the same `vehicleId` is minted "in conflict".
- **Arbiter key** (set by the contract owner, replaceable, separate from ChainIntegrate's Universal
  Profile): `markSuperseded(tokenId, reason)`, `restore(tokenId, reason)`, `resolveConflict(…)`. Its
  only power: the status of a token, with an event for every decision. No access to data, no transfer,
  no change of records.
- No `setDataForTokenId` for the contract owner on vehicle records; `renounceOwnership` disabled.

### 6.2 `ServiceRegistryFactory`

- Owned by ChainIntegrate's Universal Profile; `createRegistry(salt, owner, role, name, symbol,
  activeUntil)` deploys an EIP-1167 clone with no data; `setActiveUntil` renews or ends it;
  `isRegistry`, `roleOf`, `activeUntil`, `isActive` for the relayer, the backend, the app and the
  explorer.
- No rights inside a register.

### 6.3 `ServiceRegistry` (one per business)

- LSP8 collection owned by the business's account; tokens = records, **not transferable**.
- **Operators**: staff devices or accounts, authorized by the owner.
- **Writes are signed operations** (EIP-712, as GasTrace version 2): `recordService(payload, signer,
  validity, signature)` by the owner or an operator; anyone may submit, the signature decides. Validity
  `{ nonce, validFrom, deadline }` (at most 7 days), unordered nonces, `cancelNoncesSigned` (G-07).
- **Every** owner signature, the owner's own records included, only from an **administrator** key of the
  owner's account (EDITPERMISSIONS), not from any SIGN key; direct owner paths closed (A01). Ownership
  handed over after a 3-day wait, cancellable.
- An operator writes new records only; corrections are the owner's (A06).
- Optionally `issueVehicle(…)` for dealers and manufacturers, which mints in `VehicleRegistry` with the
  register as issuer.
- Inputs checked on-chain: dates not in the future beyond a tolerance, a non-empty commitment and
  content reference. Mileage bounds and category bits are encrypted, so they are checked by the apps and
  by the backend's schema before encryption.

### 6.4 Implementation (revised 8 December 2026, section 11)

In `contracts/service/` (licence: all rights reserved), tests in `test/contracts/service.test.js`
(`npm test`, 34 tests, each requirement with a test that tries to get round it):

- `ServiceRegistryFactory` (`VERSION` 1): `createRegistry(salt, owner, role, name, symbol, activeUntil)`,
  `setActiveUntil`, `isActive` (by date), `roleOf`, `activeUntil`, `setVehicleRegistry` (once),
  `renounceOwnership` disabled.
- `ServiceRegistry` (`VERSION` 1, 23.3 KB of the 24 KB limit), on GasTrace version 2's model:
  `recordService` (refused once the authorization has ended), `shareRecordKey` (allowed after it),
  `issueVehicle` (dealers and manufacturers), `cancelNoncesSigned`; owner operations
  `setOperatorSigned`, `setDataSigned`, `transferOwnershipSigned` / `cancelOwnershipTransferSigned` /
  `acceptOwnershipSigned` (3 days); `isAdministrator(account, key)`; validity `{ nonce, validFrom,
  deadline }`; direct paths (`setData*`, `setDataForTokenId*`, `transferOwnership`) closed; records not
  transferable; LSP4 token type NFT, token IDs unique-id (the record id chosen by the signer).
- `VehicleRegistry` (`VERSION` 1): `mint` (open), `issueVerified` (active dealer and manufacturer
  registers only), `statusOf` computed (no loop over private tokens, so many private tokens cannot block
  a verified issuance), `updateRecord`, `logEntry`, `offerTransfer` / `acceptTransfer` /
  `cancelTransferOffer`, arbiter `arbitrate` and `setVerifiedToken`; `setDataForTokenId` and
  `renounceOwnership` disabled; LSP4 token type NFT, token IDs numbers. The factories whose registers
  may issue are a list the owner keeps (`setFactory`, `isFactory`; the first one is set at deployment):
  a new version of the business registers comes with a new factory, added to the list, and the vehicles
  stay in the same registry. A factory taken off the list issues no more; what its registers issued
  stays. The vehicle registry itself is not upgradeable, so that nobody, ChainIntegrate included, can
  change a vehicle's data.
- Compiled with solc 0.8.28 from npm (offline, as GasTrace). Not audited yet.
- **Deployed on LUKSO mainnet on 11 December 2026**, owned by ChainIntegrate's Universal Profile:
  factory `0x0680Cb113E7A11513E60fA970081bEC95D33C5E7` (register implementation
  `0xFe8653a211324c12f9aD71D7d6319bAf99EeC511`), vehicle registry
  `0x7dEba0721335F97c25A48ad86bB4717B1E2c8Bd4` (docs/OPERATIONS.md §6).
- **Review before the first deployment (11 December 2026)**, two fixes, each with a test that failed
  before it:
  - `acceptTransfer` moves only the accepted token to its recipient. Before, while it ran, the LSP1
    notifications it sends to both accounts could call `transfer` and push any other vehicle (or the one
    just received) to someone who never accepted it.
  - The vehicle and record contracts write their state before minting, because the mint notifies the
    recipient's account, which may call back. Before, a dealer's account re-entering on the mint could
    issue the same vehicle twice as verified, neither in conflict.
  - Added in the same review: the list of factories above (before, the vehicle registry was bound to one
    factory for good, so a new version of the business registers would have needed a new vehicle
    registry and every vehicle moved).
- **Tests with real accounts** (`test/contracts/real-account.test.js`, 7 tests): LUKSO's Universal
  Profile, Key Manager and LSP1 delegate (v0.14.0 bytecode at their official addresses, from
  up-onboarding's fixture), accounts created as the account service creates them (an administrator key,
  an access key limited to the vehicle registry's calls), account operations sent through the service's
  LSP25 relay. They show: an access key's signature is valid for the account but refused for owner
  operations and the owner's records; a vehicle issued by a dealer, sold and sold again (dealer → first
  owner → second owner, each offered and accepted) stays the verified vehicle, and LUKSO's delegate keeps
  each account's list of assets; a relayed signature cannot be used twice; the account itself refuses an
  access key's call outside the declared ones (`NotAllowedCall`), even sent by the key paying its gas.
  An acceptance through the relay, with both accounts' delegates, costs about 413,000 gas.

**Deployment** (`scripts/deploy-service.js`, OPERATIONS.md §6): from the server with a new local key,
which then hands ownership to ChainIntegrate's Universal Profile. Universal Everything shows as creator
the addresses in the asset's `LSP4Creators[]` (written by the script: ChainIntegrate's Universal
Profile), not the deployer; the creator shows as verified once ChainIntegrate's Universal Profile lists
the asset in its `LSP12IssuedAssets[]`. Each business register can name its business the same way, from
the business's account.

### 6.5 What the contracts do not do

- No payment, no membership, no tier: prices and plans are on the platform.
- No VIN, plate or personal data in any form.

## 7. Backend and relayer

Starting from MyCarBook V2's backend (already hardened) and GasTrace's relayer.

- **Account check**: a request comes from a ChainIntegrate Account (asked to the account service),
  within the 10-vehicle limit for private accounts, or from an operator of an active register.
- **`vehicleId` service**: computes the HMAC from a VIN for authenticated users, rate-limited, logs no
  VIN.
- **Pinning**: signed, single-use, content-bound uploads; strict schemas for every JSON type; files by
  their bytes; ledger of pins for orphan clean-up; daily pin check and off-server backup (V2 tools).
- **Relayer**: accepts only the platform's contracts and registers of the factory, simulates first,
  limits per account and per register per day, refuses suspended registers, keeps a journal.
- **API for businesses' software** (workshop management systems): create a record from their own system
  with a key authorized as operator. Likely the strongest adoption lever; at least designed from the
  start, built when a first business needs it.
- Logs: at most 30 days, no content, no VIN.

## 8. Clients and the phone

**Requirement (17 November 2026): the whole service must be usable from a phone.**

| Who | Need on the phone |
|---|---|
| An owner | open the logbook, add an entry, scan a document, share the history with a buyer at the car, receive a vehicle |
| Workshop staff | at the car: scan the VIN (windscreen label, registration document), read the mileage, record the service, take photos, often offline |
| A buyer | open a share link: works in any browser, no app, no account |

### 8.1 Options

1. **ChainIntegrate Account app for Android (and later iOS)**: the phone version of the extension,
   already designed in up-onboarding (`android/README.md`: key in the Android Keystore with fingerprint
   or PIN, joining an existing account as a new device, same relay and catalog). It is the "simpler
   UP wallet" for the general public, separate from Cross_Chain's UP Wallet: to build in its own track.
2. **No app: the website on the phone** (a web app that can be added to the home screen), with the
   device's key kept in the browser and unlocked by the phone's biometrics (a passkey, through WebAuthn).
   Feasibility to check before deciding: a passkey's own key type is not the one LUKSO accounts use, so
   it would protect a separate key rather than sign directly; browser storage can be cleared (iOS in
   particular), so a backup copy stays mandatory; support of the needed WebAuthn features varies by
   phone. Attractive for owners who use the service rarely; a prototype will tell.
3. **WalletConnect to UP Wallet**, for people who already use LUKSO (as Supplier does).
4. **Workshop app**: GasTrace's model (Capacitor, phone key in the Android Keystore as the register's
   operator, VIN scanning, offline queue). Staff do not need an account of their own: their phone's key
   is an operator of the business's register, authorized by the owner.

Decision (18 November 2026): the phone app for the general public is the **ChainIntegrate Account
app** (option 1), a simpler and less crypto-flavoured UP wallet than Cross_Chain's, built in its own
track (separate repository work and conversation), on up-onboarding's shared code. The no-app option
(option 2) is postponed: it needs more work and a prototype. Here: the web app is designed
mobile-first and its signing layer pluggable (extension, ChainIntegrate Account app, WalletConnect,
later possibly the no-app option), so that the clients can come in any order; workshops use a
GasTrace-style app (option 4); buyers open share links in any browser.

## 9. Privacy and compliance

- **Roles under the GDPR**, to settle with an adviser before real use, because they change how the
  product is sold:
  - personal logbook: ChainIntegrate is controller (as in V2);
  - businesses: each is controller of the data it records about its customers; ChainIntegrate is
    processor for them (data processing agreement);
  - white-label sale: ChainIntegrate processor of the buyer.
- **Legal bases**: the service requested by the owner; for businesses, their contract with the customer
  and legal obligations; sharing only on the owner's consent.
- **What is public** (section 4.6) written in the privacy policy, in plain words, with a data
  protection impact assessment before real data.
- **Rights**: access, rectification (new versions, corrections), erasure within the limits of
  section 5.5, portability (export of the history).
- Vehicle data is personal data when linkable to a person (EDPB guidelines 01/2020 on connected
  vehicles): this is why no identifier on the chain can be computed from the VIN without the service.

## 10. From V2

- The 3 vehicles on V2's mainnet contract can be imported as "declared by the owner", with a reference
  to their V2 token and history; V2's plate and VIN stay public on V2 (they cannot be removed from
  there), the new record does not repeat them in clear.
- V2 stays live until its users have moved; its site then points to the new version.
- `vehicleId` and service-key rotation: if the key must change, a mapping from old to new identifiers
  signed by ChainIntegrate keeps the histories joined.

## 11. Alignment with the ChainIntegrate Account and GasTrace version 2 (8 December 2026)

Since this design was drafted, the ChainIntegrate Account and GasTrace have moved on. Read at
up-onboarding `879b6a4` (extension 0.6.1, `docs/integration.md`, `BACKLOG.md`) and gas-cylinder-registry
`6624410` (version 2 of the contracts in use, `DESIGN.md` §5–§11, the reviews of 13 and 20 November).
MyCarBook Service follows them, so that a client finds the same account, the same confirmations and the
same rules in every ChainIntegrate project.

### 11.1 What the ChainIntegrate Account is now

- **The one access** to ChainIntegrate's projects for people who do not use crypto: a browser extension
  (an Android app is designed, not written yet), found by the pages through **EIP-6963** ("ChainIntegrate
  Account", `it.chainintegrate.account`). It sets nothing on `window`: no `window.lukso`.
- **A closed set of sites and declared operations**: the extension serves only the `*.chainintegrate.it`
  sites of its **catalog** (`shared/catalog.js`), and only the operations each project declares there;
  anything else is refused without a window. Every request is confirmed in the extension's own window,
  described in plain words from the request itself.
- **Sign-ins** are EIP-4361 messages with a statement the project declares, the page's own domain,
  issued within 15 minutes, valid at most 7 days. **Typed data** (EIP-712) only with the declared domain
  and types, on contracts the catalog checks (e.g. "a register made by the project's factory").
  **Transactions** only to the declared contracts and functions, with value 0.
- **The gas is always ChainIntegrate's**: a project's own relayer for its signed operations (GasTrace's
  `/gcr/`), otherwise the account service, through LSP25 `executeRelayCall`, with simulation, daily caps
  per account and overall, a gas cap. The relay serves **only the accounts the service created**.
- **Administrator and access keys**: each computer has its own key. An access key has CALL limited by
  LSP6 AllowedCalls to the catalog's functions, and SIGN (which LSP6 cannot limit). Owner operations of a
  project therefore need an **administrator** key: checked by the extension (the catalog's
  `signer: "admin"`) and by the contract (GasTrace version 2: the key recovered from the signature must
  have EDITPERMISSIONS on the owner's account, `isAdministrator`).
- **Wording**: nothing the client sees recalls crypto (no blockchain, token, wallet, gas, LYX, LUKSO,
  Universal Profile…), and the tests fail if a word appears.
- **No recovery by ChainIntegrate**: it holds no key on any account; the client's backup copy and a
  second administrator computer protect the account.
- **Live tests on LUKSO mainnet** with ChainIntegrate's demo accounts; no testnet deployments of the
  projects. The catalog serves chainId 42 only.

### 11.2 What changes here

| # | Area | Today in this repository | Aligned |
|---|---|---|---|
| 1 | Finding the account | V2's page looks for `window.lukso` | The new pages find ChainIntegrate Account through EIP-6963 (as GasTrace's admin page). Other wallets: see 11.3 |
| 2 | Declared operations | — | A **MyCarBook** entry in up-onboarding's catalog: site `mycarbook.chainintegrate.it`, sign-in statements, the registers' typed data (`needs`: a register made by the factory), the vehicle registry's calls. A pull request in up-onboarding and a new extension version; existing access keys get the new calls with the extension's "Update" |
| 3 | Wording | V2's interface speaks of on-chain, token, Universal Profile | The new interface follows the account's rule, with the same kind of test; technical words only on ChainIntegrate's own pages (operator page, explorer) |
| 4 | Who pays | — | Vehicle registry (calls from the owner's account): the account service's LSP25 relay. Business registers (EIP-712): a MyCarBook relayer on GasTrace's model (journal, simulation, limits per register, alerts) |
| 5 | Upload authorization | V2's backend asks for its own `personal_sign` message, which the extension would refuse | Owners: an EIP-4361 **sign-in session** with a declared statement (as TraceabilityRegistry and Supplier Trust), then uploads within the session, with the server checks of today (account created by the service, limits, schema, file bytes). Business app (phone key, no extension): the per-upload signature bound to the content stays. To confirm (11.3) |
| 6 | Administrator keys | `ServiceRegistry` accepts owner operations from a key with ADDCONTROLLER and EDITPERMISSIONS, and the owner's own records from any SIGN key | As GasTrace version 2: **every** owner operation, the owner's own records and cancellations included, only from a key with EDITPERMISSIONS on the account (or its direct owner): `isAdministrator`. Operators (staff phones) as today |
| 7 | Signature validity | Deadline at most 7 days ahead | `{ nonce, validFrom, deadline }`: refused when expired, when `validFrom` is more than one hour ahead, when `deadline - validFrom` exceeds 7 days; `cancelNoncesSigned` by the signer for itself or by the owner for anyone |
| 8 | Direct paths | `setOperator`, `transferOwnership`, `setData` callable directly by the owner | Closed (`UseSignedOperation`): every change of a register is a signed operation the relayer sends, so the administrator rule cannot be bypassed |
| 9 | Ownership of a register | Two steps, immediate | A handover the new owner accepts only **3 days** later, cancellable meanwhile, with the relayer's e-mail alert to the register's alert addresses and to ChainIntegrate |
| 10 | Business data key | Described in §5.1 | GasTrace's scheme as is: data key made in the owner's browser at the first sign-in, password wrap (PBKDF2-SHA256, 600,000 iterations) and 24-word recovery code, key epochs and ring for a replacement, values bound to register, entry and field; the register created **without** data. GasTrace's shared library reused where possible |
| 11 | Versions | — | `VERSION()` on factory and register; the catalog, the relayer and the pages accept only the current factory |
| 12 | Activation | — | GasTrace's flow: an account without a register sees "MyCarBook Service is not active yet" and sends a ready-made e-mail; ChainIntegrate creates the register from its operator page and records the handover alert addresses |
| 13 | Phone | §8.1 | Owners: the ChainIntegrate Account Android app (up-onboarding item 16, not written yet); until then the computer. Workshop staff: a GasTrace-style app whose phone key is an operator of the register (it needs no account) |
| 14 | Where contracts go first | Testnet first | As the other projects: mainnet, tried live with ChainIntegrate's demo accounts (the catalog serves only chainId 42, so testnet contracts could not be used through the extension). The local Hardhat suite stays the place for negative tests. To confirm (11.3) |
| 15 | Review points to build in | — | From GasTrace's reviews: an operator writes only new records, corrections by the owner (A06); reliable handover alerts (N-03); an indexer for discovery and history reads rather than reading logs from the page (F17); the app's lock and its encrypted cache (A09, F18) |
| 16 | Licence | No `LICENSE` file | To choose (11.3): GasTrace is "all rights reserved", up-onboarding is MIT |

The vehicle registry's own rules (open mint, precedence, arbiter, two-step transfers) do not change:
they are calls from the owner's account, which the catalog can describe and the relay can pay for. The
catalog may ask for an administrator computer for the weightiest ones (offering or accepting a vehicle).

### 11.3 Decisions (8 December 2026)

1. **Owners' uploads**: an EIP-4361 sign-in session with a declared statement ("confirm it is you, to
   save photos and documents on MyCarBook"), then the uploads within the session, with the server's
   checks. The business app keeps a signature bound to each upload.
2. **First deployment**: LUKSO mainnet, tried live with ChainIntegrate's demo accounts, as the other
   projects; the local Hardhat suite for the negative tests.
3. **Licence**: all rights reserved, as GasTrace (`LICENSE`, `THIRD_PARTY_NOTICES.md`).
4. **Only ChainIntegrate Accounts** are served by the platform for now; existing Universal Profiles may
   come later.
5. **MyCarBook's own relayer** for the business registers, on GasTrace's model.
6. **Activation as in GasTrace**: the business asks from the page (a ready-made e-mail), ChainIntegrate
   checks it, takes the payment and creates the register for the business's account; the register
   belongs to the business, which makes its data key at the first sign-in. A self-service activation
   code may come later without changing the register.

### 11.4 Renewal, and what stays (decision of 8 December 2026)

- Each register has an **end date** for its authorization (`activeUntil` in the factory), set at
  creation and moved by ChainIntegrate at each renewal (yearly). Payment stays off the chain (invoice,
  transfer); the chain holds only the date.
- Past the date the register is **inactive by itself**, with no manual step: the contract refuses new
  records, even sent by the business paying its own gas; the vehicle registry refuses its vehicle
  issuance; the relayer and the backend stop serving it. The relayer e-mails reminders before the date
  (e.g. 30 and 7 days).
- **What stays**: everything already recorded. The business keeps reading its data (it holds the key)
  and can download it; record keys can still be handed to vehicles' holders; the vehicles' owners keep
  what they received. The files stay pinned on ChainIntegrate's node **as long as the service exists**
  (to be written in the terms of service and the privacy notice): "if the workshop closes or does not
  renew, your car's history stays".
- Private owners have no recurring cost: the invitation only. Their cost for ChainIntegrate is bounded
  by the 10-vehicle limit and the daily caps; a paid plan beyond 10 vehicles can be added later without
  changing the contracts.

## 12. Open points

1. ~~Categories and mileage public or encrypted~~: decided, section 4.7.
2. ~~Handing over past records at a claim~~: decided, section 5.3.
3. ~~Superseding private tokens~~: decided, section 4.2; the written dispute procedure (documents asked,
   times, how the decision is communicated) is still to draft.
4. PDFs: accept only images (cleaned) and convert PDFs in the app, or clean them on the server.
5. The no-app option on the phone (section 8.1, option 2): postponed; prototype before deciding.
6. Business API: format and authentication, and which management software first.
7. Legal: roles, DPIA, erasure through key destruction, terms of service (personal use of the free
   logbook, suspension).
8. Which sector first: owners, a workshop, a dealer with its workshop, a fleet. The design must not
   depend on the answer; the first pilot does.
9. ~~Two verified businesses on the same `vehicleId`~~: decided, section 4.2 ("in conflict").

## 13. Decisions

| Date | Decision |
|---|---|
| 16 Nov 2026 | No new contract for V2; the new version lives in this repository |
| 17 Nov 2026 | Onboarding only through the ChainIntegrate Account; no Membership |
| 17 Nov 2026 | Two prices: invitation (account), MyCarBook Service authorization (business register); plans on the platform |
| 17 Nov 2026 | One register per business, created by a factory (GasTrace's model) |
| 17 Nov 2026 | Free personal logbook, up to 10 vehicles per account, limit applied by the platform |
| 17 Nov 2026 | Open contracts: the value is the platform (files on ChainIntegrate's node, identifiers, attestations) |
| 17 Nov 2026 | Usable from a phone |
| 17 Nov 2026 | One repository for both sides (personal and business) |
| 18 Nov 2026 | Opaque `vehicleId` computed by the service; the VIN never on-chain, not even hashed (section 4.1) |
| 18 Nov 2026 | Content encrypted and shown only with the owner's consent (section 5) |
| 18 Nov 2026 | Professional records as non-transferable tokens in the business's register (section 4.4) |
| 18 Nov 2026 | Phone: the ChainIntegrate Account app for the general public, in its own track; no-app option postponed (section 8.1) |
| 18 Nov 2026 | Mileage and categories encrypted; on-chain only a mileage commitment; roll-back flagged by the app (section 4.7) |
| 18 Nov 2026 | Precedence: verified tokens supersede private ones automatically; ChainIntegrate arbiter key for disputes; two verified tokens marked "in conflict" (section 4.2) |
| 18 Nov 2026 | Claims: future records to the verified holder; past records only with a verified token, the business's confirmation or the registration document shown to ChainIntegrate (section 5.3) |
| 8 Dec 2026 | Align with the ChainIntegrate Account (extension 0.6.1) and GasTrace version 2 (section 11) |
| 8 Dec 2026 | Owners' uploads with a sign-in session; mainnet with demo accounts first; licence all rights reserved; ChainIntegrate Accounts only for now; MyCarBook's own relayer; activation as in GasTrace (section 11.3) |
| 8 Dec 2026 | Business authorization until a date, renewed by ChainIntegrate; past it no new record (enforced by the contract); files kept as long as the service exists (section 11.4) |
