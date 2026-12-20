# CarTrace relayer (`/relay/`)

Sends the operations that businesses sign for their registers and pays the gas on LUKSO with **its own key**,
on GasTrace's model (`gas-cylinder-registry/relayer`). Node.js, one file (`relay.js`), ethers 6.17.0 and
nodemailer, behind nginx at `https://cartrace.chainintegrate.it/relay/` (127.0.0.1:8821, `cartrace-relay.service`).
Tests: `test/relay/relay.test.js` (`npm test` at the repository's root), against the real contracts on a local chain.

Its own address, not GasTrace's: a relayer sends one transaction at a time so that its address's nonces never
collide; two services signing with the same address would. A stolen key also costs only this service's balance.

## What the relayer key can do

Nothing inside a register: it is neither an owner nor an operator anywhere, it only holds the LYX that pays the gas.
Every operation carries the signature of the register's owner (an administrator key of the business's account) or
of an authorized staff phone, and the register checks it: the relayer cannot forge or change anything. At worst it
fails to send, and anyone with LYX can send the same signed operation.

## Endpoints

| | |
|---|---|
| `GET /relay/info` | `{ relayer, chainId, factory, balance, mail, methods }` |
| `POST /relay/op { registry, method, args }` | `args` exactly as the register's function takes them (numbers as decimal strings), signature last. Answers `{ hash }` (`repeated: true` for an operation already sent), or `{ error, detail? }` with 4xx; `detail.error` names the register's refusal |
| `GET /relay/status?hash=0x…` | `{ state: pending / confirmed / failed, blockNumber }` for what it sent (the last 5,000, kept 7 days) |

Methods (`contracts/service/ServiceRegistry.sol`):

| Method | Signed by | Checked before sending |
|---|---|---|
| `recordService(payload, signer, validity, signature)` | a staff phone, or the owner (corrections only from the owner) | register active; `signer` the owner or an operator; `contentRef` ≤ 512 bytes |
| `shareRecordKey(recordId, wrap, signer, validity, signature)` | operator or owner | `signer` authorized; `wrap` ≤ 1 KB. Also for an ended register: record keys can still be handed to the cars' holders |
| `issueVehicle(vehicleId, contentHash, recordRef, signer, validity, signature)` | operator or owner | register active, role dealer or manufacturer, `signer` authorized |
| `cancelNoncesSigned(signer, nonces, by, validity, signature)` | a phone for itself, or the owner | `by` authorized; at most 50 nonces |
| `setOperatorSigned`, `transferOwnershipSigned`, `cancelOwnershipTransferSigned`, `acceptOwnershipSigned` | the owner's administrator key (the register checks it) | — |

`setDataSigned` is not sent yet: it will be, with a closed list of data keys, once the business area fixes them.

Then, for every operation:
- the register is one of CarTrace's factory (`isRegistry`): a look-alike contract cannot spend the gas;
- a **simulation**: whatever the register refuses (a wrong signature, an access computer instead of an administrator,
  a used nonce, an ended register) costs nothing and is answered by name;
- gas limit: the estimate plus 25%, at most 3 million;
- limits: 20 requests per minute per IP, 300 operations per register per day, 3,000 per day for the whole service
  (charged only for operations actually sent);
- one transaction at a time; the journal (`/var/lib/cartrace-relay/journal.json`) keeps what was sent across a restart.

The network: ChainIntegrate's node (`rpcFile`, `/etc/cartrace-relay/rpc-url`, with the relayer's own key), never a
public node.

Only accounts with CarTrace: before a new record, a certified car, a record key or a staff phone, the register's
owner account is asked to the account service (`accountCheck`: `/api/account/check` with CarTrace's key, the same
as the API's; a yes is kept for an hour). Its `projects` must include `cartrace` (or be `null`, every project); the
service unreachable means "try again shortly". Cancelling and handing the register over stay open. Without
`accountCheck` the relayer does not ask (the start line says "account check OFF").

Origins: the site itself (same origin) and `allowedOrigins` (the staff app, later); any other site is refused.

## E-mails

With the SMTP settings (`/etc/cartrace-relay/smtp.env`, the same values as GasTrace's relayer):
- **low balance**: under `minBalanceWarn` (0.5 LYX), at most one a day, to `NOTIFICATION_EMAIL`;
- **handover of a register**: whoever starts it (through the relayer or not), the relayer sees
  `OwnershipTransferStarted` and e-mails the register's addresses (`handoverAlerts`, written by ChainIntegrate when
  it creates the register) and ChainIntegrate, so that an unwanted handover is cancelled within its 3 days.

## Installation on the server

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin cartrace-relay
sudo install -d -m 750 -o root -g cartrace-relay /etc/cartrace-relay
cd /var/www/mycarbook-service/relay && npm ci --omit=dev
sudo node relay.js new-key /etc/cartrace-relay/relayer.key   # prints the relayer's address
sudo chown cartrace-relay:cartrace-relay /etc/cartrace-relay/relayer.key
read -rs -p "Node key for cartrace-relay: " K; echo; printf 'https://rpc.chainintegrate.it/rpc/%s\n' "$K" | sudo install -m 640 -o root -g cartrace-relay /dev/stdin /etc/cartrace-relay/rpc-url; unset K
sudo install -m 640 -o root -g cartrace-relay config.example.json /etc/cartrace-relay/config.json
sudo install -m 600 -o cartrace-relay -g cartrace-relay /etc/cartrace-api/account-check-key /etc/cartrace-relay/account-check-key
sudo install -m 600 -o cartrace-relay -g cartrace-relay smtp.env.example /etc/cartrace-relay/smtp.env   # then the password
sudo cp cartrace-relay.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now cartrace-relay
```

Fund the printed address with a few LYX from ChainIntegrate's profile. The key never leaves the server; keep no copy
of it elsewhere (losing it costs only its balance: make a new one).

A new register: add its alert addresses to `handoverAlerts` in `/etc/cartrace-relay/config.json`
(`"0x<register>": ["ufficio@…"]`), then `sudo systemctl restart cartrace-relay`.
