// A private Testnet world per visitor: its own issuer, asset, contracts and holder.
import {
  Address,
  Asset,
  AuthClawbackEnabledFlag,
  AuthRevocableFlag,
  Keypair,
  Networks,
  Operation,
  StrKey,
} from '@stellar/stellar-sdk';
import {
  addr,
  bytes,
  call,
  classic,
  i128,
  pqCall,
  read,
  server,
  soroban,
  u64,
  type Source,
} from './chain';
import { pqKey, pqSign, type PqKey } from './pq';

/** Contract code already uploaded to Testnet (see deployments/testnet.json). */
const PQ_ACCOUNT_WASM = '4c0a6747d01e2dcc9ec9992ddde58fb3901f059d97dff990a47c72270c72b978';
const RECOVERY_WASM = 'b7806046229e6a1878144422d7fbc1dda185711357ede7df4752399926a98591';
/** Derived from a public label, so nobody knows its private key. */
const CANARY = 'GCFX6F4W7NNEEY3G7S5ZMOKATZJSK6Y4CEUKSR552PECCWIFWMJEC6JT';

export const DELAY_SECONDS = 30;
export const AMOUNT = 1000n * 10_000_000n;

export interface Sandbox {
  issuer: Keypair;
  /** Only pays fees. It has no authority over anything. */
  relayer: Keypair;
  /** The investor's ordinary Ed25519 account. */
  holder: Source;
  issuerKey: PqKey;
  backupKey: PqKey;
  issuerAccount: string;
  asset: string;
  recovery: string;
}

export type Log = (label: string, hash?: string) => void;

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g)!.map((pair) => parseInt(pair, 16)));
const salt = () => crypto.getRandomValues(new Uint8Array(32));

async function deploy(
  source: Keypair,
  wasmHash: string,
  constructorArgs: Parameters<typeof Operation.createCustomContract>[0]['constructorArgs']
) {
  const { hash, result } = await soroban(
    source,
    Operation.createCustomContract({
      address: new Address(source.publicKey()),
      wasmHash: fromHex(wasmHash),
      salt: salt(),
      constructorArgs,
    })
  );
  return { hash, id: Address.fromScVal(result.returnValue!).toString() };
}

interface AssetOptions {
  code: string;
  delaySeconds: number;
  issuerKey: PqKey;
}

/**
 * Creates a clawback-enabled asset administered by a new recovery contract, then disables the
 * issuer account's Ed25519 key. From then on only the ML-DSA issuer key has authority.
 */
export async function launchAsset(
  relayer: Keypair,
  { code, delaySeconds, issuerKey }: AssetOptions,
  log: Log
) {
  const issuer = Keypair.random();
  log('Creating the issuer account');
  await server.fundAddress(issuer.publicKey());

  const asset = new Asset(code, issuer.publicKey());
  const assetId = asset.contractId(Networks.TESTNET);

  const flagged = await classic(issuer, [
    Operation.setOptions({ setFlags: AuthRevocableFlag | AuthClawbackEnabledFlag }),
  ]);
  log('Issuer enables clawback', flagged.hash);

  const sac = await soroban(issuer, Operation.createStellarAssetContract({ asset }));
  log('Asset contract deployed', sac.hash);

  const account = await deploy(relayer, PQ_ACCOUNT_WASM, [bytes(issuerKey.publicKey)]);
  log('Issuer ML-DSA account deployed', account.hash);

  const recovery = await deploy(relayer, RECOVERY_WASM, [
    addr(assetId),
    addr(account.id),
    bytes(StrKey.decodeEd25519PublicKey(CANARY)),
    u64(BigInt(delaySeconds)),
  ]);
  log('Recovery contract deployed', recovery.hash);

  const admin = await soroban(issuer, call(assetId, 'set_admin', [addr(recovery.id)]));
  log('Recovery contract becomes the asset admin', admin.hash);

  const locked = await classic(issuer, [Operation.setOptions({ masterWeight: 0 })]);
  log("Issuer's Ed25519 key disabled", locked.hash);

  return { issuer, asset, assetId, issuerAccount: account.id, recovery: recovery.id };
}

/** `investor` lets a real wallet receive the test asset; by default one is generated. */
export async function createSandbox(log: Log, investor?: Source): Promise<Sandbox> {
  const relayer = Keypair.random();
  const holder = investor ?? Keypair.random();
  const issuerKey = pqKey();

  log('Funding throwaway Testnet accounts');
  const fresh = [relayer, ...(investor ? [] : [holder])];
  await Promise.all(fresh.map((kp) => server.fundAddress(kp.publicKey())));

  const options = { code: 'TBILL', delaySeconds: DELAY_SECONDS, issuerKey };
  const { issuer, asset, assetId, issuerAccount, recovery } = await launchAsset(
    relayer,
    options,
    log
  );

  const trusted = await classic(holder, [Operation.changeTrust({ asset })]);
  log('Investor adds a trustline', trusted.hash);

  const minted = await pqCall(relayer, issuerAccount, issuerKey, recovery, 'mint', [
    addr(holder.publicKey()),
    i128(AMOUNT),
  ]);
  log('Investor receives 1,000 TBILL', minted.hash);

  return {
    issuer,
    relayer,
    holder,
    issuerKey,
    backupKey: pqKey(),
    issuerAccount,
    asset: assetId,
    recovery,
  };
}

export async function registerBackup(box: Sandbox, log: Log) {
  const args = [addr(box.holder.publicKey()), bytes(box.backupKey.publicKey)];
  const message = await read(box.relayer, box.recovery, 'register_message', args);
  const proof = bytes(pqSign(box.backupKey, message, 'LIFEBOAT-V1'));
  const { hash } = await soroban(box.holder, call(box.recovery, 'register', [...args, proof]));
  log('Backup key registered', hash);
}

export async function deployNewWallet(box: Sandbox, log: Log) {
  const key = pqKey();
  const { id, hash } = await deploy(box.relayer, PQ_ACCOUNT_WASM, [bytes(key.publicKey)]);
  log('New ML-DSA wallet deployed', hash);
  return { id, key };
}

/** Arguments of `request_recovery`, signed by `signer`. */
export async function signedRequest(box: Sandbox, destination: string, signer: PqKey) {
  const args = [addr(box.holder.publicKey()), addr(destination)];
  const message = await read(box.relayer, box.recovery, 'request_message', args);
  return [...args, bytes(pqSign(signer, message, 'LIFEBOAT-V1'))];
}

export async function balanceOf(box: Sandbox, owner: string): Promise<bigint> {
  return read(box.relayer, box.asset, 'balance', [addr(owner)]);
}
