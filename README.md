# Lifeboat

### Lost the key? Keep the asset.

On Stellar, **a lost wallet key means lost money.** Billions of dollars in tokenized treasuries, funds
and bonds now live on the network, and every one of them is one lost laptop, one phishing click or one
misplaced seed phrase away from being gone for good. There is no "forgot password" button.

**Lifeboat is that button.** Investors set up a backup key while everything is fine. If the wallet is
ever lost or stolen, the backup brings the assets home, with the issuer's approval and a safety
window in between. And because the backup is **quantum-safe**, it keeps working even on the day today's
wallet signatures can be forged.

**Live app: https://stellar-lifeboat.vercel.app** · **Demo video (5 min): https://youtu.be/HImgkvHvCQM**

> Test network only. Not audited. Please do not use it with real money.

**Jump to:** [Watch the demo](https://youtu.be/HImgkvHvCQM) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Test the full flow](#test-the-full-flow-step-by-step) · [Test Q-Day](#test-q-day-the-quantum-emergency) · [Proof on-chain](#proof-on-the-test-network) · [Honest limits](#honest-limits) · [Run it yourself](#run-it-yourself)

---

## Why this matters

- **Lost keys are permanent.** Nobody can reset a Stellar key, not even the issuer of the asset.
- **Stolen keys are worse.** A thief with the key *is* the owner, as far as the network can tell.
- **Quantum computers are coming for signatures.** Stellar's own plan acknowledges that today's
  Ed25519 signatures will need replacing. On that day, even careful holders can no longer prove who
  they are, unless they prepared a different kind of key in advance.

Lifeboat solves all three with one idea: **a backup key that lives outside the wallet and is verified
on-chain by a quantum-safe signature (ML-DSA-65, NIST FIPS 204).**

## What you get

| | |
|---|---|
| **Backup in 60 seconds** | An encrypted key file and a passphrase. No seed phrases to copy by hand. |
| **Recovery that cannot be abused** | The issuer approves, a waiting period runs, and the real owner can press **Not me** to stop a stranger's request. |
| **Quantum-safe by design** | The backup key is verified on-chain by Protocol 30's native ML-DSA support. |
| **A complete Q-Day rescue path** | The issuer declares an emergency, freezes balances, and investors recover into a quantum-safe wallet they can keep using. We found no other Stellar project covering the whole path. |
| **A safer issuer** | The issuer's ordinary key is **switched off** on creation. Authority lives in a quantum-safe key instead. |
| **No servers, no database** | The app is a static website. Every key is made in your browser and never leaves it. All state lives on the Stellar network. |

## How it works

```mermaid
flowchart LR
  A[Investor makes a backup key] --> B[Wallet lost or stolen]
  B --> C[Request with the backup key]
  C --> D{Issuer reviews}
  D -->|Approve| E[Waiting period]
  D -->|Reject| X[Stopped]
  E -->|Owner presses Not me| D
  E --> F[Assets move to the new wallet]
```

1. The **investor** creates a backup file while they still have their wallet.
2. Later, the wallet is lost or stolen.
3. The investor uses the backup file to ask for their assets on a new wallet.
4. The **issuer** checks the request and approves it.
5. After a waiting period, the assets move. The real owner could have stopped it at any time before.

---

## Try it in 2 minutes

No wallet, no setup. Open the live app, choose **How it works**, and click through. You play both the
issuer and the investor, on real Stellar Testnet transactions. Choose **Q-Day: Ed25519 is broken** to
watch the quantum emergency end to end.

## Test the full flow, step by step

Pick the path that suits you:

| Path | You need | Time |
|---|---|---|
| **A. Guided demo** | Nothing | 2 min |
| **B. Full flow with temporary wallets** | Nothing, just two browser tabs | about 10 min |
| **C. Full flow with a real wallet** | [Varial (formerly Freighter)](https://chromewebstore.google.com/detail/varial-wallet/bcacfldlkkdogcmkkibnjlakofdplcbk) on **Test Net**, with two accounts | about 12 min |

**Before you start (paths B and C)**
- Open **two tabs**: one for the **issuer**, one for the **investor**.
- You will create **three different passphrases**: one for the issuer, one for the investor's backup, and
  (only for Q-Day) one for the quantum-safe wallet. Write them down. **They cannot be reset.**
- Path B: choose **Temporary wallet** when connecting. For the "new wallet" later, choose **New
  temporary wallet**. Path C: use your two Varial accounts, and switch accounts in the extension.

### Part 1. The issuer creates an asset

1. Open **Issuer** → **New asset**.
2. Enter a name such as `GOLD`, keep the waiting period, and choose a passphrase (10+ characters).
   Repeat it. Each rule turns from ✗ to ✓ as you meet it.
3. Click **Create asset**. A progress bar runs while the asset and its recovery contract are deployed
   on Testnet (about a minute).
4. A key file downloads. Drop it back into the box to prove you saved it.

> ✔ **You should see:** the dashboard on the **Invite** tab. Click **Copy invite link**.

The issuer needs no wallet. If you reload this tab, use **My asset** and drop the key file again.

### Part 2. The investor receives the asset

1. In the investor tab, open the invite link and click **Connect wallet** (Temporary wallet, or
   Varial with the **Old** account).
2. Click **Allow this wallet to receive GOLD** (path C: approve in your wallet).
3. In the issuer tab, open **Send**, paste the investor's wallet address (click the address button at
   the top right to see it in full), enter `250`, and click **Send**.
4. In the investor tab, click **Refresh**.

> ✔ **You should see:** `250 GOLD` and the label **Not protected**.

### Part 3. The investor protects the wallet

1. Choose the investor passphrase twice, then click **Download backup**.
2. Drop the file back in to check it, then click **Protect my wallet** (path C: approve).

> ✔ **You should see:** the label **Protected** and a shield.

### Part 4. The wallet is lost. Recover it.

1. Switch to a **new** wallet: choose **New temporary wallet**, or switch accounts in Varial and
   reconnect from the wallet button.
2. Open **Recover** and drop the backup file.
3. Click **Allow this wallet to receive GOLD**, enter the **investor** passphrase, and click
   **Request recovery**.

> ✔ **You should see:** "Waiting for your issuer."

4. In the issuer tab, open **Requests**, click **Refresh**, and click **Approve**.
5. In the investor tab, click **Check again**. When the countdown ends, click **Receive my assets**.

> ✔ **You should see:** `250 GOLD` on the new wallet. The old wallet is empty.

**Try the safety nets too:** ask for a recovery, then use **Not me** from the old wallet's **Protect**
tab, or press **Reject** as the issuer. Enter a wrong passphrase to see it refused.

---

## Test Q-Day, the quantum emergency

This is the part no other wallet recovery tool covers. Run Parts 1 to 3 first, so you have a protected
investor. **Declaring Q-Day cannot be undone**, so use a test asset.

**The issuer raises the alarm**

1. In the issuer tab, open **Emergency** at the bottom, click **Declare Q-Day**, then **Click again to
   confirm**.
2. In the **Freeze protected investors** list, click **Freeze** next to the investor.

> ✔ **You should see:** the label **Frozen**. Back in the investor tab, click **Refresh**: the label
> turns **Frozen** and a Q-Day banner appears.

**The investor escapes into a quantum-safe wallet**

3. Open **Recover** and drop the backup file. The app now asks for a **quantum-safe wallet**.
4. Choose a wallet passphrase, click **Create wallet**, then drop the downloaded wallet file back in.
5. Enter the **investor** passphrase and click **Request recovery**.
6. In the issuer tab: **Requests** → **Refresh** → **Approve**.
7. In the investor tab: **Check again**, wait for the countdown, then **Receive my assets**.

> ✔ **You should see:** "Recovered into your quantum-safe wallet."

**The assets are really usable**

8. Open the **Quantum wallet** tab, drop the wallet file, enter its passphrase, and click **Open**.
9. Send some assets out: enter any address in **Send to**, an **Amount**, and click **Send**.

> ✔ **You should see:** "Sent." and a lower balance, authorized by the quantum-safe key alone.

---

## Proof on the test network

Everything above runs on real Stellar Testnet transactions. These came from the scripted run:

| What happened | Transaction |
|---|---|
| Issuer's original key switched off | [view](https://stellar.expert/explorer/testnet/tx/f5bf673627b459c3974fdd0e6dc5f407497cb12f4c97d54a3d73c5eda21fc221) |
| Investor added a backup key | [view](https://stellar.expert/explorer/testnet/tx/7425c109a66376e3d0ca26a01e7d30a4930c92d1d42844e616e91a1d3af06454) |
| Recovery requested with the backup key only | [view](https://stellar.expert/explorer/testnet/tx/67ee58c28c2b343e698e33fd113fbb2ac889c2946de62d96b62d9eaeb5f664b7) |
| Issuer approved | [view](https://stellar.expert/explorer/testnet/tx/8d23d8728e62ec7dcb0687ad59600c7ba6645125710334ed68cc9475bcf3a038) |
| Assets moved to the new wallet | [view](https://stellar.expert/explorer/testnet/tx/99bbfd289a25dfc7916b8abdeb0375d5a794413db787e3d0c4e5c07702de73e9) |
| Emergency mode switched on | [view](https://stellar.expert/explorer/testnet/tx/c59379a71b8d495c6608d5ed221fdc504c11ae9898c6f788d686b547bc21d411) |
| Protected balance frozen | [view](https://stellar.expert/explorer/testnet/tx/27a00958882e6f897811b3019b8913ecbd158db438a63354314e9ebfc94f6c9a) |

Recovery contract:
[`CCJSRBFVRSNAO2IMSBKRHCQB43ZF6JWOHGWYYYUGL33BF5YSHFXTJPZR`](https://lab.stellar.org/r/testnet/contract/CCJSRBFVRSNAO2IMSBKRHCQB43ZF6JWOHGWYYYUGL33BF5YSHFXTJPZR).
All IDs are in [`deployments/testnet.json`](deployments/testnet.json). Run `npm run e2e` (see below) to
reproduce the whole flow with fresh accounts.

## Under the hood

| Piece | What it does |
|---|---|
| **Recovery contract** (Soroban, Rust) | Holds each investor's backup key, runs the request, approval, objection and waiting rules, and moves the assets by acting as the asset's admin. 14 unit tests. |
| **Quantum-safe account contract** | A smart account that only an ML-DSA-65 key can control. It is the issuer's authority, and the investor's wallet after Q-Day. |
| **Canary** | An Ed25519 key nobody can sign for. If someone ever does, the contract can enter Q-Day by itself. Covered by unit tests; it cannot be demonstrated live, since nobody holds its key. |
| **Web app** (React) | Makes keys and encrypted files in your browser, and talks straight to Stellar RPC. No backend. |

Built with Soroban SDK 30 and Stellar's native ML-DSA verification (Protocol 30 "Bell"). The contracts
are small: the recovery contract is about 15 KB and the quantum-safe account about 3.5 KB.

## Honest limits

We would rather tell you than have you find out.

- **Testnet only, and unaudited.**
- **The issuer has the final say** on every recovery. That is the point of a safety window, but it
  means the issuer is trusted.
- **Only assets created in Lifeboat can be protected**, because clawback must be on before investors
  add their trustlines.
- **Investors who never made a backup cannot be helped.** A thief who gets a wallet *before* its owner
  makes a backup could make one first.
- **Network fees still use ordinary wallets.** Stellar itself is not post-quantum yet. The quantum-safe
  wallet decides who can move the assets, and an ordinary wallet only pays the fee.
- **Replacing a lost backup file** is built and tested in the smart contract, but not in the web app yet.
- The issuer's request list shows roughly the last 7 days. Older investors can be found by wallet address.

---

## Run it yourself

No passwords, keys or `.env` file needed.

**Website** (needs Node.js 22.12 or newer):

```bash
cd web
npm install
npm run dev
```

**Smart contracts** (needs Rust with the `wasm32v1-none` target, and Stellar CLI 30):

```bash
cargo test                                  # unit tests
stellar contract build                      # build
cd scripts && npm install && npm run e2e    # full run on the test network, about 3 minutes
```

The last command creates its own test accounts and rewrites `deployments/testnet.json`. On Windows, if
the tests fail with a `dlltool` error, run `rustup override set stable-x86_64-pc-windows-msvc` first.

| Folder | Contents |
|---|---|
| `contracts/recovery` | The recovery rules; also manages the asset |
| `contracts/pq-account` | A smart account controlled by a quantum-safe key (ML-DSA-65) |
| `web` | The website |
| `scripts` | The automated test-network run |

---

*Built for Stellar Hacks: Full Orbit.*
