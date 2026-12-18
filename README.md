# Lifeboat

**Lost your wallet key? Keep your asset.**

Lifeboat helps investors get their tokenized assets back on Stellar when they lose their wallet. It
uses a backup key that stays safe even against future quantum computers.

**Live demo: https://stellar-lifeboat.vercel.app**

> Test network only. Not audited. Do not use it with real money.

## How it works

1. The **investor** creates a backup file while they still have their wallet.
2. Later, the wallet is lost or stolen.
3. The investor uses the backup file to ask for their assets on a new wallet.
4. The **issuer** checks the request and approves it.
5. After a waiting period, the assets move to the new wallet.

## Try it (2 minutes, no wallet needed)

Open the live demo, click **Run the demo**, and follow the buttons. Setup takes about a minute.

## Step by step

You need two browser tabs: one for the **issuer** and one for the **investor**.
For the investor, create two accounts in your wallet: **Old** (the one that gets "lost") and **New**.

**Wallet setup:** install [Varial (formerly Freighter)](https://chromewebstore.google.com/detail/varial-wallet/bcacfldlkkdogcmkkibnjlakofdplcbk)
and switch it to **Test Net**. The app shows a guide if it is on the wrong network.
No extension? Choose **Temporary wallet** when connecting. It is for testing only.

### 1. Issuer: create an asset

1. Open **Issuer** → **New asset**.
2. Enter a name (for example `GOLD`), a waiting period, and a passphrase of 10+ characters. Repeat it.
   Each rule turns green when it is met.
3. Click **Create asset** and wait about a minute.
4. A key file downloads. Drop it back in the box to confirm.
5. The dashboard opens on the **Invite** tab. Click **Copy invite link**.

The issuer needs no wallet. Keep the key file and passphrase safe: **without them nobody can
approve recoveries.** If you reload the tab, use **My asset** and drop the file again. It then opens on **Requests**.

### 2. Investor: receive the asset (Old account)

1. Open the invite link in a new tab. Click **Connect wallet** → **Varial (Freighter)** with the **Old** account.
2. Click **Allow this wallet to receive GOLD** and approve in your wallet.
3. In the issuer tab, open **Send**, paste the Old wallet address, enter an amount, and click **Send**.
4. In the investor tab, click **Refresh**. The balance appears.

### 3. Investor: protect the wallet

1. Choose a passphrase (it can differ from the issuer's) and repeat it.
2. Click **Download backup**, then drop the file back in to check it.
3. Click **Protect my wallet** and approve. The label changes to **Protected**.

Keep the backup file and passphrase somewhere safe. **You need both, and the passphrase cannot be reset.**

### 4. Lose the wallet, then recover (New account)

1. In your wallet, switch to the **New** account. In the app, click the wallet button at the top
   right → **Varial (Freighter)**.
2. Open **Recover** and drop your backup file.
3. Click **Allow this wallet to receive GOLD** and approve.
4. Enter your backup passphrase, click **Request recovery**, and approve.
5. In the issuer tab, open **Requests**, click **Refresh**, check the request, and click **Approve**. (**Reject** says no.)
6. In the investor tab, click **Check again**. When the countdown ends, click **Receive my assets** and approve.

The balance is now on the **New** account.

**A request you did not make?** Open **Protect** with the old wallet and click **Not me**.

## If quantum computers break today’s wallets

Stellar wallets use a kind of signature that powerful quantum computers could one day fake. If that
happens, the issuer opens **Issuer** → **Emergency** and declares **Q-Day** (this cannot be undone).

- New backups close, and investors see a notice.
- The issuer can **Freeze** protected investors, so a faked signature cannot move their balance.
- Recovery then only accepts a new quantum-safe wallet.

**Recovering after Q-Day (investor)**

1. Open **Recover** and drop your backup file.
2. Create a **quantum-safe wallet**: choose a passphrase and download the wallet file. Drop it back in to check it.
3. Enter your backup passphrase and send the request. The issuer approves it.
4. When the countdown ends, click **Receive my assets**.
5. Open the **Quantum wallet** tab, drop the wallet file and your passphrase to see your balance and send assets out.

Keep the wallet file and its passphrase safe. **Without them the assets cannot be used.**

Limit: Stellar still checks network fees with ordinary signatures, so a normal wallet pays the fee. The
quantum-safe wallet decides who may move the assets.

## Good to know

- The issuer has the final say on every recovery.
- Only assets created in Lifeboat can be protected.
- Investors who never made a backup cannot be helped.
- A thief who has your wallet before you make a backup can make one first.
- The issuer's request list shows about the last 7 days. Older investors can be found by their wallet
  address.
- Replacing a lost backup file is ready in the smart contract, but not in the web app yet.

## Proof on the test network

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
All IDs are in [`deployments/testnet.json`](deployments/testnet.json).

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
cargo test                  # tests
stellar contract build      # build
cd scripts && npm install && npm run e2e   # full run on the test network, about 3 minutes
```

The last command creates its own test accounts and rewrites `deployments/testnet.json`.

On Windows, if the tests fail with a `dlltool` error, run
`rustup override set stable-x86_64-pc-windows-msvc` first.

## For developers

| Folder | Contents |
|---|---|
| `contracts/recovery` | The recovery rules; also manages the asset |
| `contracts/pq-account` | A smart account controlled by a quantum-safe key (ML-DSA-65) |
| `web` | The website |
| `scripts` | The automated test-network run |

Built with Soroban SDK 30 and Stellar's ML-DSA signature verification (Protocol 30).
