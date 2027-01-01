# CarTrace: the roadmap

28 December 2026. The order of the work, with its points and sub-points. Details stay in the documents each point
names; this page says **what comes next and what it depends on**. Tick a point when it is on `main`; write the date
when it is online and tried by the owner.

Rules for every point: clients' pages use no technical words (README, "Rule for every page"); Italian and English
together; a browser test for each flow; guide and privacy notice updated in the same pull request; no change to the
deployed contracts.

## Where things stand

| Part | State |
|---|---|
| Contracts (vehicles, business registers, factory) | on LUKSO mainnet |
| `/api/`, `/relay/` | online |
| `/operator.html`: create, renew and end a register | done |
| Owners' space `/app/`: cars, entries, photos, statistics, sale, move to another account | online; the sale and the move not yet tried with real accounts |
| Business area `/azienda/` | designed ([BUSINESS-AREA.md](BUSINESS-AREA.md)), **to be approved** |
| Staff phones | the contract, the relayer and the catalog know them; no app yet |

## Choices (agreed when this page is merged)

| Question | Answer |
|---|---|
| A new domain for businesses? | No: `cartrace.chainintegrate.it/azienda/`. Same certificate, same security rules, same account sign-in |
| Inside the ChainIntegrate Account app? | The page opens there too, as GasTrace's does, for the business's owner on an administrator phone. Nothing separate to install |
| A new administration page for ChainIntegrate? | No: new sections in `/operator.html`. Only the arbiter gets its own page (`/arbitro.html`), because it uses another key |
| Staff phones? | GasTrace's system: the phone makes its own key, the owner authorizes its code, the phone signs, the relayer sends. Its own app, because staff have no ChainIntegrate Account |
| When is the staff app needed? | After the pilot in the browser: the area works first from the owner's computer or phone |

## What each stage waits for

| Stage | Before it starts | Decided by |
|---|---|---|
| 1 | nothing: the plan is ready | the owner's go-ahead |
| 2 | stage 1 online and tried | — |
| 3 | the business area approved; TankTrace's block ready (3.1); the account's new version (3.4); after how many days a record counts as late (proposed: 7) | the owner; TankTrace; ChainIntegrate Account |
| 3.8, the pilot | privacy roles, customers' data and terms | a consultant |
| 4 | the pilot | the owner |
| 5 | what happens to a customer's own entries when the dealer certifies the car (5.4) | the owner, on a proposal |
| 6 | the authority's answers on deadlines (replaced tank, ten years, imported cars); the privacy basis for reminders; real serial plates; where the code service runs; an accredited installer | the owner, with TankTrace |
| 7 | stage 3 | — |

## Stage 1 · A car used by more than one person

The owner lets another account add entries to one car, and takes the permission back at any time. An account is
personal and is never shared.

- [x] **1.1 Server**
  - [x] people per car: invited, active, removed; what each one sees
  - [x] entries waiting for the owner, encrypted, with their photos; deleted from the server once sealed or refused
  - [x] the car's holder read from the registry at every request, so a sale ends every permission
  - [x] limits per car and per day; tests
- [x] **1.2 Owner's pages**
  - [x] "Let someone use this car": find the account, choose what they see, review
  - [x] "To confirm": seal or refuse each entry; "added by" in the story
  - [x] change what they see; remove
- [x] **1.3 The other person's pages**
  - [x] accept the invitation; "Cars you use"; new entry; its state; leave
- [x] **1.4 What they see**
  - [x] only their own entries: no key of the car
  - [x] the whole story: a new car key for the owner and them, with the earlier ones; another new key on removal
- [x] **1.5 With a sale or a move**: notice about the entries still waiting; permissions end
- [x] **1.6 Guide, privacy notice, DESIGN, API guide**

One pull request. Tried live in this order: own entries only, then the whole story, back again, then removed.

## Stage 2 · Foundations for what follows

Records cannot be rewritten: these must exist before the first business writes one.

- [ ] **2.1 Corrections, the same for everybody**: the original stays visible, the correction carries its reason
  - [x] owner's entries: "Correct", reason required (typing, date, mileage, amount, wrong car, entered twice, other)
  - [x] the car's details: old and new value, with the reason, in the story
  - [x] statistics, mileage and deadlines use the corrected value only
- [x] **2.0 For every owner** (1 January 2027, DESIGN §5.8): insurance (its policy never goes to a buyer), road tax, the
  deadlines with a calendar file, the story as a PDF, an entry's form by kind, full tanks
- [ ] **2.2 The car's details**
  - [ ] fuel (petrol, diesel, LPG, methane, hybrid, electric)
  - [ ] first registration and delivery as two dates; new, nearly new (registered by the dealer) or used
  - [ ] a car not registered yet, for certified cars only
- [ ] **2.3 Receiving a new car**: it stays new for its first owner, with the delivery's date and mileage
- [ ] **2.4 Handing over the businesses' records** with the car: their keys go to the new owner

## Stage 3 · The business area

**Gate: the owner approves BUSINESS-AREA.md**, updated with the outcome of the review of 28 December 2026.

- [ ] **3.1 The format of a record** (format 2)
  - [ ] one visit, several jobs; the mileage once
  - [ ] a key for each job inside the same file, so one job can be left out of a shared story and the rest still checks
  - [ ] the reason of a correction; TankTrace's block with its "confirmed" event, prepared by TankTrace before this stage
  - [ ] before the format is fixed, tried on real workshop declarations, which never enter a repository (TankTrace)
- [ ] **3.2 ChainIntegrate's side: `/operator.html`**
  - [ ] activation: from the request to the register, with the link for the business
  - [ ] levels of each register: open, suspend, end; the check made; the history
  - [ ] state of each register: first sign-in done, phones, records, end date
- [ ] **3.3 The proof of a level** (`/api/`)
  - [ ] a dedicated signing key, kept as the others; renewal; public address in the pages' configuration
  - [ ] the state of a level readable by whoever holds a story that contains its proof
- [ ] **3.4 ChainIntegrate Account's catalog** (another repository, a new version of extension and app)
  - [ ] the register's settings (`SetData`), missing today: needed by the first sign-in
  - [ ] to be agreed before 3.5 starts, because it needs a release
  - [ ] adding a computer to an account created on the phone (not possible with app 0.2.0): without it, a business owner
    who started from the phone uses the area from the phone only
- [ ] **3.5 First sign-in**
  - [ ] data password and 24 words; the register's data key; its public key
  - [ ] the relayer sends `setDataSigned` for the allowed keys only
- [ ] **3.6 The area, from the browser**
  - [ ] overview: what needs attention, end dates, drafts
  - [ ] cars; new record with one level, servicing; review; signature
  - [ ] drafts when offline, for every job; sent when back online
  - [ ] corrections, only by the owner of the business that did the job, from an administrator device; a record on the
    wrong car is cancelled there and made again on the right one
  - [ ] settings, export, handover of the register
- [ ] **3.7 The record reaches the car's owner**
  - [ ] its key handed to the holder; past records confirmed by the business
  - [ ] locked records shown as such in `/app/`
  - [ ] "recorded N days later"; suspended businesses; records waiting for a confirmation
- [ ] **3.8 Pilot** with one business, servicing only

## Stage 4 · Staff phones

GasTrace's system (`gas-cylinder-registry`: `app/`, `android/`, `docs/app.md`).

- [ ] **4.1 Taken as it is**: the phone's key (DeviceKeyPlugin), fingerprint or PIN, set-up QR, the phone's code
  authorized by the owner, queue of unsent documents, revocation, releases and update notice
- [ ] **4.2 Changed for CarTrace**
  - [ ] the phone does **not** hold the register's data key: it writes with a key made for that record
  - [ ] the VIN: camera or typing, instead of cylinder barcodes; its anonymous code from the server
  - [ ] the levels each phone may use
  - [ ] sign-in of a phone to `/api/` without an account
- [ ] **4.3 In the area**: Phones page (set-up QR, authorize, name, levels, revoke, cancel unsent signatures)
- [ ] **4.4 The app**: its own identifier and signing key, Google Play, privacy form, guide with pictures

## Stage 5 · Dealers and manufacturers

- [ ] **5.1 Certified cars**: issue, offer to the customer; no second certificate for a car that has one
- [ ] **5.2 Manufacturer to dealer to customer**
- [ ] **5.3 At delivery**: registration date asked, with a reminder; earlier records handed over
- [ ] **5.4 The customer had already added the car**: what happens to their entries
- [ ] **5.5 `/arbitro.html`**: disputes between certified cars
- [ ] **5.6 A gas car with no tank recorded** says "tank not recorded yet"

## Stage 6 · Gas systems, with TankTrace

- [ ] **6.1 From TankTrace**: the tank's code service and the rules file (the block's format comes with 3.1)
  - [ ] `/api/` asks the service for a tank's code and keeps no copy; whether a suspended business gets one: to decide
  - [ ] the rules file copied at build; the rule and its version written in the record; a notice if a newer rule gives
    another date
- [ ] **6.2 Levels** "Tank data" and "Gas systems" (accreditation checked)
- [ ] **6.3 Recording a tank**
  - [ ] fitted, replaced, removed, taken off and fitted again, confirmed; several tanks on one car
  - [ ] a missing date added later; an unreadable serial, never matched by itself, with a notice if its deadline is nearer
  - [ ] a system fitted later: the owner is asked to update the car's fuel
- [ ] **6.4 The installer's page**: tanks by deadline, a message ready for the customer, "I no longer follow it"
- [ ] **6.5 The deadline** in the car's story: attested, confirmed, waiting for the date
  - [ ] a new gas car counts from the first registration, a system fitted later from its inspection
  - [ ] two different dates: the nearer one counts, with a notice, until a "Gas systems" business confirms
  - [ ] a correction that moves the deadline later: both dates shown until confirmed
  - [ ] a reminder to update the registration document within 30 days of a replacement
- [ ] **6.6 Trial** with one accredited installer, after the authority's answers and the privacy basis for reminders
- [ ] **6.7 Methane** only when its rules are verified

## Stage 7 · The shared story

- [ ] **7.1 A link** for a buyer, an appraiser, an insurer: whole story, a period, without amounts, single jobs left out
- [ ] **7.2 `/storia/`**: checks everything before showing it; says that something was left out, not what
- [ ] **7.3 Corrections and suspensions** always visible

## Public pages, along the way

| When | What |
|---|---|
| Stage 1 | Guide and privacy notice for people using a car |
| Before the pilot (3.8) | Privacy notice and terms for businesses: roles, customers' data, the end of a register; to be read by a consultant |
| After the pilot | Home: the business section leads to the area, with what really exists; businesses' guide |
| Stage 4 | The staff app in the home and in the guide |
| Stage 6 | Gas systems in the home |

## Later, not placed yet

- Confirming several entries at once (needs ChainIntegrate Account's catalog).
- Notices on the phone; PDF files attached to an entry; deleting one's data; asking for a validation.
