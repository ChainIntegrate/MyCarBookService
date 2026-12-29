# CarTrace API (`/api/`)

The server side of CarTrace's owners' app and business area (`docs/DESIGN.md` §7, §11.3). Node.js, `node:http`,
ethers 6.17.0 as its only dependency, behind nginx at `https://cartrace.chainintegrate.it/api/` (127.0.0.1:8820,
`cartrace-api.service`). Tests: `test/api/api.test.js` (`npm test` at the repository's root), against the real
contracts on a local chain.

## Who is served

- **ChainIntegrate Accounts with CarTrace only**: at sign-in the account is asked to the account service
  (`/api/account/check`, with CarTrace's own key); its `projects` must include `cartrace` (or be `null`, every
  project), otherwise `403 cartrace_not_enabled`. A yes is kept for an hour, and asked again before each write
  (`/api/vehicle-id`, `/api/files`, `POST /api/keys`) and on `/api/me`, so a project taken away stops an open
  session within the hour. Service unreachable: "try later" (on `/api/me`, let through).
- **Owners**: any session. At most 10 cars per private account (`/api/vehicle-id` refuses an 11th), 20 VIN codes
  and 60 uploads (50 MB) a day.
- **Businesses**: a session signed by an **administrator** key of an account owning an **active** register of the
  factory: no car limit, 500 VIN codes and 1,000 uploads a day. An access computer of the same account, or an ended
  register, falls back to the owners' limits.
- **Staff phones** (the register's operators, with no account): one upload per signature, as GasTrace's drivers.

## Endpoints

| | |
|---|---|
| `GET /api/health` | `{ ok, chainId }` |
| `POST /api/session/challenge { address }` | `{ message, ticket }`: an EIP-4361 message for `cartrace.chainintegrate.it`, statement **"Sign in to CarTrace."**, valid 7 days, to be signed within 10 minutes; the ticket is an HMAC, so no state is kept for it |
| `POST /api/session { message, ticket, signature }` | the signature checked with ERC-1271 on the account, each message once; the account must be a ChainIntegrate Account; answers `{ account, administrator, expires }` and sets the session cookie (`ct_session`, HttpOnly, Secure, SameSite=Strict, Path=/api/, until the message's expiry) |
| `POST /api/session/end` | clears the cookie |
| `GET /api/me` | `{ account, administrator, cars, carLimit, registers: [{ address, name, role, active, activeUntil }] }` |
| `POST /api/vehicle-id { vin }` | `{ vehicleId, checkDigit }`: `HMAC-SHA256(vinKey, "cartrace:vehicle:v1:" + VIN)`, the VIN normalized (upper case, no spaces or dashes, 17 characters, no I/O/Q); `checkDigit` `"ok"` or `"mismatch"` (only a warning: European VINs often have none). The VIN is never logged or stored |
| `POST /api/files { purpose, data }` | stores on ChainIntegrate's IPFS node (pinned) and answers `{ cid, uri, keccak256, size }`. `data` in base64. `purpose: "data"`: an encrypted JSON envelope, exactly `{ v: 1, alg: "A256GCM", iv, ct, kid? }` (base64url), at most 64 KB; `"file"`: an encrypted photo or document, `CTF1` + 12-byte IV + ciphertext, at most 5 MB. Anything in clear is refused. Each pin in `pins.jsonl` (CID, purpose, account or register, size) |
| `GET /api/keys`, `GET /api/keys/history`, `POST /api/keys { record }` | the owner's logbook key (`docs/DESIGN.md` §5.6): the record the owner's device made, with the private key encrypted under the owner's password and recovery code. The server checks its shape, stores it in `<dataDir>/keys/<account>.json` and keeps every version (a new password appends one; a different public key is refused, 409). It cannot open it. **Back these files up**: without them owners need their device's copy |
| `POST /api/keys/public { account }` | an account's public key, for a workshop or a seller handing it a key |
| `POST /api/profiles/search { q }` | finding whoever receives a car by name: LUKSO's profile index (`search_profiles`, `profileIndex` in the configuration, default `https://envio.lukso-mainnet.universal.tech/v1/graphql`), asked by this server so a browser talks to CarTrace only. `q`: a name, `@name#abcd` (narrowed by the first 4 characters of the address) or an address. Answers `[{ address, name, tag: "@name#abcd", picture, canReceive, you }]`, `canReceive` when the account has a logbook key; 30 per minute per account; nothing stored |
| `POST /api/people/list { tokenId }` | the owner: who uses the car, with their public keys, and the entries waiting (`docs/DESIGN.md` §5.7) |
| `POST /api/people/set { tokenId, account, scope, card }` | the owner invites an account with a logbook key, or changes what it sees: `scope` `"story"` or `"own"`; `card` an encrypted `data` file (4 KB). 4 people per car, 20 invitations or changes a day |
| `POST /api/people/remove { tokenId, account }` | the owner takes someone out, or someone leaves or declines |
| `POST /api/people/accept { tokenId }`, `GET /api/people/mine` | the invited account accepts; what an account may use, and how many entries wait on its own cars |
| `POST /api/pending/photo { tokenId, data }`, `POST /api/pending/photo/read { tokenId, id }` | a photo for an entry, encrypted (3 MB, 60 MB waiting per car); read by the owner and its author |
| `POST /api/pending/add { tokenId, file, photos }` | an entry for the owner: an encrypted `data` file (16 KB) and at most 3 photos; 50 waiting per car; counts as uploads |
| `POST /api/pending/withdraw { tokenId, id }`, `POST /api/pending/done { tokenId, id, result }` | the author takes it back; the owner says `"sealed"` or `"refused"`: the photos are deleted |
| `GET /api/profiles/me` | this account as others find it: `{ address, name, tag, picture }` |
| `POST /api/rpc { jsonrpc, id, method, params }` | reading the network for the site's pages (the operator page today): ChainIntegrate's node, whose URL and key stay on the server. Reading methods only, one call per request (no batches), logs of one address over at most 100,000 blocks, 300 per minute per IP, apart from the limit of the other requests (60) |
| `POST /api/files { purpose, data, operator }` | the same for a staff phone, without a session: `operator: { register, key, nonce, validUntil, signature }`, a personal_sign of the message below by an operator key of an active register; valid at most an hour, each nonce once |

The staff phone's message (`uploadMessage` in `lib/app.js`):

```
CarTrace upload
Site: cartrace.chainintegrate.it
Register: <register address>
Content: <keccak256 of the bytes>
Nonce: <16-64 hex>
Valid until: <ISO time>
```

Every `POST` needs `content-type: application/json` and `x-cartrace: 1`, and an `Origin`, when present, equal to the
site's. Errors are `{ error, problem? }`: 400 `bad_request` / `bad_payload`, 401 `no_session` / `bad_signature`, 403
`not_an_account` / `car_limit` / `not_an_operator` / `register_not_active` / `origin`, 409 `used`, 429 `rate_limited`
/ `daily_limit`, 502 `storage_unavailable`, 503 `account_service_unavailable`.

## Secrets

In `/etc/cartrace-api/`, readable by the service only:

| File | What | If lost |
|---|---|---|
| `rpc-url` | the URL of ChainIntegrate's node with CarTrace API's own key (`https://rpc.chainintegrate.it/rpc/<key>`) | a new key from the node |
| `vin-key` | 32 bytes in hex: the VIN codes' key | **critical**: no VIN finds its history again. Keep a copy off the server (password manager) |
| `session-key` | sessions' and tickets' key | everyone signs in again |
| `account-check-key` | CarTrace's key for the account service (the same line is in its `project-keys`) | a new one in both places |

## Keys never leave the server

- In files under `/etc/cartrace-api/`, readable by root and the service only; never in the repository, the configuration
  or a page (the operator page reads through `/api/rpc`).
- ethers writes the node's URL, key included, into its errors: everything the service logs goes through
  `lib/redact.js` first (the URL and the key become `<node>`); answers never carry an error's text. Tested.
- At installation the key is typed with `read -s`: not shown, not kept in the shell's history, never on a command line.

## Installation on the server

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin cartrace-api
sudo install -d -m 750 -o root -g cartrace-api /etc/cartrace-api
sudo install -d -m 700 -o cartrace-api -g cartrace-api /var/lib/cartrace-api
for f in vin-key session-key account-check-key; do openssl rand -hex 32 | sudo install -m 640 -o root -g cartrace-api /dev/stdin /etc/cartrace-api/$f; done
read -rs -p "Node key for cartrace-api: " K; echo; printf 'https://rpc.chainintegrate.it/rpc/%s\n' "$K" | sudo install -m 640 -o root -g cartrace-api /dev/stdin /etc/cartrace-api/rpc-url; unset K
sudo cp /var/www/mycarbook-service/api/config.example.json /etc/cartrace-api/config.json
cd /var/www/mycarbook-service/api && npm ci --omit=dev
sudo cp cartrace-api.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now cartrace-api
```

Then the account service's `project-keys` gets the line `cartrace <the content of account-check-key>`.

## Local backup

`backup.sh`, every night through `cartrace-api-backup.timer` (03:17, and at the next start if the server was off):
a dated archive of `/var/lib/cartrace-api` (the owners' logbook keys, the people who use a car and the entries waiting, the list of stored files, the daily counters)
and `/etc/cartrace-api` (the secrets) in `/var/backups/cartrace-api`, readable by root only, the latest 30 kept. It
checks that the archive opens and holds the logbook keys. It protects against a deletion or a broken file on this
server, not against losing the server: the VIN key needs its copy off the server as well.

```bash
sudo cp /var/www/mycarbook-service/api/cartrace-api-backup.service /var/www/mycarbook-service/api/cartrace-api-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now cartrace-api-backup.timer
sudo systemctl start cartrace-api-backup.service && sudo journalctl -u cartrace-api-backup -n 2 --no-pager
```

Restore (the service stopped first): `sudo tar -xzf /var/backups/cartrace-api/cartrace-api-<date>.tar.gz -C /`, then
`sudo systemctl start cartrace-api`. One owner's key only: extract `var/lib/cartrace-api/keys/<account>.json`.

