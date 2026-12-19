// Deploys Lifeboat to Stellar Testnet and runs the whole recovery flow with fresh keys.
// Build the contracts first: `stellar contract build`
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa';
import { getMessage } from '@noble/post-quantum/utils';
import {
  Address,
  Asset,
  AuthClawbackEnabledFlag,
  AuthRevocableFlag,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const PASSPHRASE = Networks.TESTNET;
const DELAY_SECONDS = 60n; // short on purpose, so the demo can be re-run
const AMOUNT = 1000n * 10_000_000n;
const root = new URL('../', import.meta.url);

const server = new rpc.Server(RPC_URL);
const transactions = {};
const rejected = {};

// --- ML-DSA -----------------------------------------------------------------

const pqKey = () => {
  const seed = new Uint8Array(randomBytes(32));
  return { seed, ...ml_dsa65.keygen(seed) };
};
const pqSign = (key, message, context) =>
  ml_dsa65.internal.sign(key.secretKey, getMessage(message, new TextEncoder().encode(context)));

/** A curve point derived from a public label, so nobody knows its private key. */
function canaryPublicKey() {
  for (let counter = 0; ; counter++) {
    const candidate = createHash('sha256').update(`LIFEBOAT canary v1:${counter}`).digest();
    try {
      const point = ed25519.ExtendedPoint.fromHex(new Uint8Array(candidate)).clearCofactor();
      return { counter, bytes: point.toRawBytes() };
    } catch {
      // not a point on the curve, try the next counter
    }
  }
}

// --- Transactions -----------------------------------------------------------

const bytes = (value) => nativeToScVal(value, { type: 'bytes' });
const addr = (value) => new Address(value).toScVal();
const i128 = (value) => nativeToScVal(value, { type: 'i128' });

async function build(source, operation) {
  const account = await server.getAccount(source.publicKey());
  return new TransactionBuilder(account, { fee: '1000000', networkPassphrase: PASSPHRASE })
    .addOperation(operation)
    .setTimeout(120)
    .build();
}

async function submit(label, source, tx) {
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`${label}: submission refused`);
  const result = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (result.status !== 'SUCCESS') throw new Error(`${label}: ${result.status} ${sent.hash}`);
  transactions[label] = sent.hash;
  console.log(`  ok  ${label}  ${sent.hash}`);
  return result;
}

const classic = async (label, source, operation) =>
  submit(label, source, await build(source, operation));

const soroban = async (label, source, operation) =>
  submit(label, source, await server.prepareTransaction(await build(source, operation)));

const call = (contract, fn, args, auth) =>
  Operation.invokeContractFunction({ contract, function: fn, args, auth });

async function simulate(source, operation) {
  return server.simulateTransaction(await build(source, operation));
}

async function read(source, contract, fn, args) {
  const sim = await simulate(source, call(contract, fn, args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

async function expectRejection(label, source, operation) {
  const sim = await simulate(source, operation);
  if (!rpc.Api.isSimulationError(sim)) throw new Error(`${label}: should have been rejected`);
  rejected[label] = sim.error.split('\n')[0];
  console.log(`  rejected as expected: ${label}`);
}

/** Invokes a function that needs authorization from an ML-DSA smart account. */
async function pqCall(label, feePayer, account, key, contract, fn, args) {
  const recorded = await simulate(feePayer, call(contract, fn, args));
  if (rpc.Api.isSimulationError(recorded)) throw new Error(`${label}: ${recorded.error}`);
  const validUntil = (await server.getLatestLedger()).sequence + 100;

  const auth = await Promise.all(
    recorded.result.auth.map((entry) =>
      authorizeEntry(
        entry,
        async (_preimage, payload) => ({
          signatureScVal: bytes(pqSign(key, payload, 'LIFEBOAT-ACCOUNT-V1')),
          address: account,
        }),
        validUntil,
        PASSPHRASE,
        account
      )
    )
  );
  // Simulated again with the signature attached, so ML-DSA verification is budgeted.
  return soroban(label, feePayer, call(contract, fn, args, auth));
}

async function upload(label, source, file) {
  const wasm = readFileSync(new URL(`target/wasm32v1-none/release/${file}`, root));
  await soroban(label, source, Operation.uploadContractWasm({ wasm }));
  return createHash('sha256').update(wasm).digest();
}

async function deploy(label, source, wasmHash, constructorArgs) {
  const result = await soroban(
    label,
    source,
    Operation.createCustomContract({
      address: new Address(source.publicKey()),
      wasmHash,
      salt: randomBytes(32),
      constructorArgs,
    })
  );
  return Address.fromScVal(result.returnValue).toString();
}

// --- Flow -------------------------------------------------------------------

// Fail before spending any Friendbot funds if the contracts have not been built.
for (const file of ['lifeboat_pq_account.wasm', 'lifeboat_recovery.wasm']) {
  if (!existsSync(new URL(`target/wasm32v1-none/release/${file}`, root))) {
    console.error(`Missing ${file}. Build the contracts first, from the repo root:\n\n  stellar contract build\n`);
    process.exit(1);
  }
}

console.log('Funding fresh Testnet accounts...');
const issuer = Keypair.random();
const relayer = Keypair.random(); // only pays fees, has no authority
const holder = Keypair.random(); // the investor who later "loses" this key
const holder2 = Keypair.random(); // used to show the Q-Day freeze
for (const kp of [issuer, relayer, holder, holder2]) await server.fundAddress(kp.publicKey());

const issuerPq = pqKey();
const backup = pqKey();
const backup2 = pqKey();
const newWallet = pqKey();
const canary = canaryPublicKey();
const asset = new Asset('TBILL', issuer.publicKey());
const assetId = asset.contractId(PASSPHRASE);

console.log('Issuing a clawback-enabled test asset...');
await classic(
  'issuer_flags',
  issuer,
  Operation.setOptions({ setFlags: AuthRevocableFlag | AuthClawbackEnabledFlag })
);
await classic('holder_trustline', holder, Operation.changeTrust({ asset }));
await classic('holder2_trustline', holder2, Operation.changeTrust({ asset }));
await soroban('deploy_asset_contract', issuer, Operation.createStellarAssetContract({ asset }));

console.log('Deploying contracts...');
const accountHash = await upload('upload_pq_account', relayer, 'lifeboat_pq_account.wasm');
const recoveryHash = await upload('upload_recovery', relayer, 'lifeboat_recovery.wasm');
const issuerAccount = await deploy('deploy_issuer_account', relayer, accountHash, [
  bytes(issuerPq.publicKey),
]);
const destination = await deploy('deploy_new_wallet', relayer, accountHash, [
  bytes(newWallet.publicKey),
]);
const recovery = await deploy('deploy_recovery', relayer, recoveryHash, [
  addr(assetId),
  addr(issuerAccount),
  bytes(canary.bytes),
  nativeToScVal(DELAY_SECONDS, { type: 'u64' }),
]);

console.log('Handing the asset to the contract and disabling the issuer key...');
await soroban('set_admin', issuer, call(assetId, 'set_admin', [addr(recovery)]));
await classic('lock_issuer_key', issuer, Operation.setOptions({ masterWeight: 0 }));

for (const [name, kp] of [['holder', holder], ['holder2', holder2]]) {
  await pqCall(`mint_to_${name}`, relayer, issuerAccount, issuerPq, recovery, 'mint', [
    addr(kp.publicKey()),
    i128(AMOUNT),
  ]);
}

console.log('Registering backup keys...');
for (const [name, kp, key] of [['holder', holder, backup], ['holder2', holder2, backup2]]) {
  const args = [addr(kp.publicKey()), bytes(key.publicKey)];
  const message = await read(relayer, recovery, 'register_message', args);
  await soroban(
    `register_${name}`,
    kp,
    call(recovery, 'register', [...args, bytes(pqSign(key, message, 'LIFEBOAT-V1'))])
  );
}

console.log('Holder lost their key: recovering with the backup key only...');
const requestArgs = [addr(holder.publicKey()), addr(destination)];
const requestMessage = await read(relayer, recovery, 'request_message', requestArgs);
await expectRejection(
  'request signed by the wrong key',
  relayer,
  call(recovery, 'request_recovery', [
    ...requestArgs,
    bytes(pqSign(pqKey(), requestMessage, 'LIFEBOAT-V1')),
  ])
);
await soroban(
  'request_recovery',
  relayer,
  call(recovery, 'request_recovery', [
    ...requestArgs,
    bytes(pqSign(backup, requestMessage, 'LIFEBOAT-V1')),
  ])
);
await expectRejection(
  'execute before approval',
  relayer,
  call(recovery, 'execute', [addr(holder.publicKey())])
);
await pqCall('approve', relayer, issuerAccount, issuerPq, recovery, 'approve', requestArgs);
await expectRejection(
  'execute during the waiting period',
  relayer,
  call(recovery, 'execute', [addr(holder.publicKey())])
);

console.log(`Waiting out the ${DELAY_SECONDS}s delay...`);
await new Promise((resolve) => setTimeout(resolve, Number(DELAY_SECONDS + 20n) * 1000));
await soroban('execute', relayer, call(recovery, 'execute', [addr(holder.publicKey())]));

console.log('The new wallet spends with its ML-DSA key...');
await pqCall('spend_from_new_wallet', relayer, destination, newWallet, assetId, 'transfer', [
  addr(destination),
  addr(issuerAccount),
  i128(10_000_000n),
]);

console.log('Q-Day: issuer declares it, anyone can freeze a registered holder...');
await pqCall('declare_qday', relayer, issuerAccount, issuerPq, recovery, 'declare_qday', []);
await soroban('freeze_holder2', relayer, call(recovery, 'freeze', [addr(holder2.publicKey())]));
await expectRejection(
  'transfer by a frozen holder',
  holder2,
  call(assetId, 'transfer', [
    addr(holder2.publicKey()),
    addr(issuerAccount),
    i128(10_000_000n),
  ])
);

// --- Verify and record ------------------------------------------------------

const balance = async (id) =>
  (await read(relayer, assetId, 'balance', [addr(id)])).toString();
const issuerRecord = await (await fetch(`${HORIZON_URL}/accounts/${issuer.publicKey()}`)).json();

const report = {
  network: 'testnet',
  generatedAt: new Date().toISOString(),
  asset: { code: 'TBILL', issuer: issuer.publicKey(), contract: assetId },
  contracts: { recovery, issuerAccount, newWallet: destination },
  canary: {
    label: 'LIFEBOAT canary v1',
    counter: canary.counter,
    publicKey: StrKey.encodeEd25519PublicKey(canary.bytes),
  },
  finalState: {
    lostHolderBalance: await balance(holder.publicKey()),
    newWalletBalance: await balance(destination),
    issuerMasterWeight: issuerRecord.signers.find((s) => s.key === issuer.publicKey())?.weight,
  },
  transactions,
  rejectedInSimulation: rejected,
};

mkdirSync(new URL('deployments/', root), { recursive: true });
writeFileSync(new URL('deployments/testnet.json', root), JSON.stringify(report, null, 2) + '\n');
// Test-only secrets, ignored by git, so the web app can reuse this deployment.
const hex = (u8) => Buffer.from(u8).toString('hex');
writeFileSync(
  new URL('testnet-keys.secret.json', root),
  JSON.stringify(
    { issuerPqSeed: hex(issuerPq.seed), newWalletSeed: hex(newWallet.seed), backup2Seed: hex(backup2.seed) },
    null,
    2
  ) + '\n'
);
console.log(JSON.stringify(report.finalState));
