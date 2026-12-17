# Lifeboat

Account recovery for holders of tokenized assets on Stellar, using a backup post-quantum key
(ML-DSA-65, NIST FIPS 204) that keeps working even if Ed25519 is broken.

**Status: work in progress.** Contracts, unit tests and a scripted end-to-end flow on Testnet work.
The web app has three parts:

- **Issuer** (`#/issuer`): create a clawback-enabled asset, share an invite link, send tokens, and
  approve or reject recoveries. Authority is an ML-DSA key in a passphrase-encrypted file.
- **Investor** (`#/investor`): connect Freighter or a temporary Testnet wallet, create a backup key
  file, and recover with it.
- **Demo** (`#/demo`): a guided run playing both sides.

The request list is built from contract events, which Testnet RPC keeps for about 7 days; older
investors can be looked up by address. Only assets created here can be protected, because clawback
must be on before investors add their trustlines.

## Try the web demo

**Live: https://stellar-lifeboat.vercel.app** (setup takes about a minute, then there is a
30-second waiting period after approval).

To run it locally you need Node.js 22.12+.

```bash
cd web && npm install && npm run dev
```

Open the printed URL and press **Start the demo**. It builds a private Testnet sandbox (about a
minute), so no wallet or secret is needed.

## Verified on Testnet

| Contract | ID |
|---|---|
| Recovery | [`CCJSRBFV…XTJPZR`](https://lab.stellar.org/r/testnet/contract/CCJSRBFVRSNAO2IMSBKRHCQB43ZF6JWOHGWYYYUGL33BF5YSHFXTJPZR) |
| Issuer ML-DSA account | [`CBAYAFLN…C6NJX74`](https://lab.stellar.org/r/testnet/contract/CBAYAFLNDEPLPYY6MINUQZAIT4XCV2OMDJVGITALDUYKSWK5AC6NJX74) |
| Recovered wallet | [`CBI6I2NW…URTX4Y`](https://lab.stellar.org/r/testnet/contract/CBI6I2NWR5GZYBOMIDSHBIVV5GVBRN6YUTJOPET7CAJGDJ5LA6URTX4Y) |

| Step | Transaction |
|---|---|
| Issuer key disabled (master weight 0) | [`f5bf6736…`](https://stellar.expert/explorer/testnet/tx/f5bf673627b459c3974fdd0e6dc5f407497cb12f4c97d54a3d73c5eda21fc221) |
| Backup key registered | [`7425c109…`](https://stellar.expert/explorer/testnet/tx/7425c109a66376e3d0ca26a01e7d30a4930c92d1d42844e616e91a1d3af06454) |
| Recovery requested with the backup key only | [`67ee58c2…`](https://stellar.expert/explorer/testnet/tx/67ee58c28c2b343e698e33fd113fbb2ac889c2946de62d96b62d9eaeb5f664b7) |
| Approved by the issuer's ML-DSA account | [`8d23d872…`](https://stellar.expert/explorer/testnet/tx/8d23d8728e62ec7dcb0687ad59600c7ba6645125710334ed68cc9475bcf3a038) |
| Balance clawed back and minted to the new wallet | [`99bbfd28…`](https://stellar.expert/explorer/testnet/tx/99bbfd289a25dfc7916b8abdeb0375d5a794413db787e3d0c4e5c07702de73e9) |
| New wallet spends with ML-DSA | [`c0a121a3…`](https://stellar.expert/explorer/testnet/tx/c0a121a39ef8ee9d1b714cd6531b5df47da43dea0a638005edf2fd64d2ba8382) |
| Q-Day declared | [`c59379a7…`](https://stellar.expert/explorer/testnet/tx/c59379a71b8d495c6608d5ed221fdc504c11ae9898c6f788d686b547bc21d411) |
| Registered holder frozen | [`27a00958…`](https://stellar.expert/explorer/testnet/tx/27a00958882e6f897811b3019b8913ecbd158db438a63354314e9ebfc94f6c9a) |

All hashes are in [`deployments/testnet.json`](deployments/testnet.json). Rejections (wrong key, no
approval, waiting period, frozen holder) are checked by simulation, so they have no transaction.
The demo uses a 60-second waiting period; a real issuer would use days.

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

Needs Rust stable with the `wasm32v1-none` target, Stellar CLI 30 and Node.js 22.12+.

```bash
cargo test                 # unit tests
stellar contract build     # WASM
cd scripts && npm install && npm run e2e   # full flow on Testnet, about 3 minutes
```

The script creates and funds its own throwaway accounts. No secrets are needed. It overwrites
`deployments/testnet.json` with the new IDs.

On Windows with the GNU Rust toolchain, the tests may fail with a `dlltool` error. Use the MSVC
toolchain instead: `rustup override set stable-x86_64-pc-windows-msvc`.
