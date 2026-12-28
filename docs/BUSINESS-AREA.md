# The business area: levels, records made of blocks, the proof of a level

**Proposal of 22 December 2026, to be approved by the owner.** It answers TankTrace's requests
(`ChainIntegrate/vehicle-gas-tank-registry`, `docs/CARTRACE-LINK.md` and `docs/BUSINESS-AREA.md` there, read at
`main` 7f171f5) and shapes `/azienda/` (README, section D). No contract changes: `ServiceRegistry` is at 23,324 of
24,576 bytes, and its role is set once (`initialize`).

## 1. Facts this rests on

- One public role per register, never changed. Only dealer (4) and manufacturer (5) issue certified cars
  (`canIssueVehicles`): the activation request asks "do you sell cars and want to certify them?".
- The server cannot read a record, so it cannot refuse one for its kind: whoever reads checks a signed proof (§4).
- A phone is authorized or not (`isAuthorized`); levels per phone are a limit of the pages.
- Corrections are signed by the register's owner only (`CorrectionsByOwnerOnly`), from an administrator device.
- A signature lasts at most 7 days (`MAX_VALIDITY`); a service date at most one day ahead.
- One mileage seal per record (`kmCommitment`, never zero).
- A phone writes without the register's data key (a fresh record key, wrapped for the register's public key); in
  the pilot phones do not hold the data key.

## 2. Levels

Kept by ChainIntegrate in CarTrace's service (`/api/`), with their history (level, from, until, check made), and
managed from a new section of the operator page. Several at once; changes take effect that day; records made while
a level was open stay valid; earlier records are never promoted.

| Level | Blocks | Condition |
|---|---|---|
| Servicing | `cartrace.service` | |
| Tyres | `cartrace.tyres` | |
| Body work | `cartrace.body` | |
| Inspections | `cartrace.inspection` | Role inspection centre, checked by ChainIntegrate |
| Tank data | `tanktrace.tank`, event `found` | |
| Gas systems | `tanktrace.tank`, every event; includes tank data | Accreditation |

Certified cars are not a level: the role decides them. The levels each phone uses are the business's choice, kept
in the register's settings file, encrypted with its data key (phones' names and levels), referenced from the
register's data (`setDataSigned`): staff names never reach ChainIntegrate.

## 3. The record as a list of blocks (format 2)

```json
{ "v": 2,
  "visit": { "date": "YYYY-MM-DD", "km": 48213, "salt": "…" },
  "levels": [ { "proof": "…" } ],
  "blocks": [ { "type": "cartrace.service", "v": 1, "level": "servicing", "data": {} },
              { "type": "tanktrace.tank", "v": 1, "level": "gas-systems", "data": {} } ] }
```

- The mileage once per visit (one seal on the chain). A block's type is named by the project that defines it;
  `tanktrace.tank` v1 belongs to TankTrace (its DESIGN §4.2).
- A reader shows the blocks it knows and lists the others as "another job, not readable by this version".
- Format 1 records read as one `cartrace.service` block.
- The public side stays as today (anonymous car, business, date, fingerprint, mileage seal): the blocks are inside
  the encrypted content, so a gas job is never public.

## 4. The proof of a level

- `{ register, levels: [...], from, to, issued }` signed by a **dedicated key** of ChainIntegrate with no other
  power (not ChainIntegrate's profile, not the relayer), kept on the API server like the other keys. Its address,
  and the earlier ones, are in the pages' configuration.
- Lasts 7 days (a signature's longest validity); the page renews it when less than 3 days are left.
- A block is authorized when the visit's date lies within a proof for that level and register. A proof may cover
  past days when the history says the level was open, so a queued record finds its proof.
- A phone never signs with a proof that does not cover the visit's date: it keeps the job queued and asks for a
  proof when back online.
- Readers online also ask the register's level history (sessions only), so a suspension shows at once.
- Without a covering proof the job is shown with a neutral notice ("the business was not authorized for this job on
  that date") and does not count for deadlines (a tank's deadline: "not attested").

## 5. TankTrace's requests

| # | Answer |
|---|---|
| R-3 | Yes: the tank block in the owner's story with TankTrace's words; in shared stories only if the owner includes it |
| R-4 | Yes, with the mileage once per visit and project-named block types (§3) |
| R-6 | Yes, levels kept by ChainIntegrate in the service; per-phone choice in the register's encrypted settings (§2) |
| R-7 | Yes: approval and serial go from the browser to CarTrace's server, which asks TankTrace's service with its key and keeps no copy; tank records need a connection |
| R-8 | Yes, as a versioned rules file from TankTrace, copied into the site at build (no download by the browser); the record keeps rule and version; a newer rule giving another date shows a notice, never a silent change |
| R-9 | Yes, as in §4 |

## 6. Pages (`/azienda/`)

Activation request · First sign-in (data key with password and 24 words, as owners; its public key and the settings
reference written with `setDataSigned`, which the relayer will send for allowed data keys only, signed by the owner
from an administrator device of an account with CarTrace) · Overview · Cars · New record (the car once, then the
jobs among the levels of the register and of the phone, review, signature) · Handing over to owners · Staff phones
(QR, names, levels, cancel unsent signatures) · Levels (open, suspended, available, request) · Certified cars
(dealer, manufacturer) · Settings (register handover, export).

## 7. Order of work

1. First sign-in (`setDataSigned` in the relayer) and the common part with one level, servicing, already in
   format 2.
2. The proof of a level and the operator page's levels.
3. Phones and their levels, handing over to owners, overview.
4. Tank data, then gas systems, with TankTrace's code service (R-7) and rules (R-8).
5. The tank in the owner's story and in shared stories (R-3).
