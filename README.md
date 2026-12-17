# Lifeboat

Account recovery for holders of tokenized assets on Stellar, using a backup post-quantum key
(ML-DSA-65, NIST FIPS 204) that keeps working even if Ed25519 is broken.

**Status: work in progress.** Contracts and unit tests are written. Nothing is deployed yet, and
there is no web app yet.

## Who it is for

Issuers of clawback-enabled assets whose holders can lose a key or have it stolen.

## How it works

| Step | Who signs | What happens |
|---|---|---|
| `register` | Holder's account **and** the backup key | The backup key is bound to the holder |
| `request_recovery` | Backup key | A recovery to a new destination is queued |
| `approve` | Issuer | The waiting period starts |
| `object` | Holder's account (once per request) | Approval is withdrawn until the issuer approves again |
| `execute` | Anyone | Balance is clawed back and minted to the destination |

**Q-Day mode** switches on when the issuer declares it, or when anyone presents a signature from the
*canary* key, an Ed25519 public key built so that nobody knows its private key. In Q-Day mode:

- no new registrations or objections,
- registered holders can be frozen by anyone,
- recovery destinations must be contract accounts, since `G…` accounts rely on Ed25519.

## Limits

- The issuer stays a trusted party and can reject or approve requests.
- The asset must have revocable and clawback flags set before holders create trustlines.
- Holders who do not register cannot be helped. A thief who holds a holder's key *before* the holder
  registers can register first.
- Lifeboat protects asset ownership records. It does not make the Stellar network itself
  post-quantum secure.
- Unaudited. Testnet only.

## Layout

```text
contracts/recovery     Recovery registry and asset admin
contracts/pq-account   ML-DSA-65 smart account, for the issuer and as a recovery destination
```

## How to run

Needs Rust stable.

```bash
cargo test
```
