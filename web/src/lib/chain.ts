// Thin Testnet helpers: build, simulate, sign and submit.
import {
  Address,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { ACCOUNT_CONTEXT, pqSign, type PqKey } from './pq';

const PASSPHRASE = Networks.TESTNET;
/** A wallet that signs outside this app, such as a browser extension. */
export interface ExternalSigner {
  publicKey(): string;
  signExternally(tx: Transaction): Promise<Transaction>;
}
export type Source = Keypair | ExternalSigner;

async function signed(source: Source, tx: Transaction) {
  if (source instanceof Keypair) {
    tx.sign(source);
    return tx;
  }
  return source.signExternally(tx);
}

export const server = new rpc.Server('https://soroban-testnet.stellar.org');

/**
 * Testnet only. Friendbot sometimes answers "already funded" for an account it just created,
 * so a failure counts as success when the account exists, and is tried once more otherwise.
 */
export async function fund(address: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await server.fundAddress(address);
      return;
    } catch (err) {
      const exists = await server.getAccount(address).then(
        () => true,
        () => false
      );
      if (exists) return;
      if (attempt >= 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

export const bytes = (value: Uint8Array) => nativeToScVal(value, { type: 'bytes' });
export const addr = (value: string) => new Address(value).toScVal();
export const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
export const u64 = (value: bigint) => nativeToScVal(value, { type: 'u64' });

export const call = (
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  auth?: xdr.SorobanAuthorizationEntry[]
) => Operation.invokeContractFunction({ contract, function: fn, args, auth });

async function build(source: Source, operations: xdr.Operation[]) {
  const account = await server.getAccount(source.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: '1000000',
    networkPassphrase: PASSPHRASE,
  });
  operations.forEach((op) => builder.addOperation(op));
  return builder.setTimeout(120).build();
}

async function send(tx: Transaction) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error('Testnet refused the transaction. Try again.');
  const result = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (result.status !== 'SUCCESS') throw new Error(`Transaction ${result.status}: ${sent.hash}`);
  return { hash: sent.hash, result };
}

/** Classic operations; `signers` covers operations with their own source account. */
export async function classic(
  source: Source,
  operations: xdr.Operation[],
  signers: Keypair[] = []
) {
  const tx = await signed(source, await build(source, operations));
  if (signers.length) tx.sign(...signers);
  return send(tx);
}

export async function soroban(source: Source, operation: xdr.Operation) {
  const tx = await server.prepareTransaction(await build(source, [operation]));
  return send(await signed(source, tx));
}

export async function simulate(source: Source, operation: xdr.Operation) {
  return server.simulateTransaction(await build(source, [operation]));
}

export async function read(source: Source, contract: string, fn: string, args: xdr.ScVal[]) {
  const sim = await simulate(source, call(contract, fn, args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result!.retval);
}

/** Throws unless the call is refused for the stated reason, e.g. "Contract, #4". */
export async function expectRejection(source: Source, operation: xdr.Operation, reason: string) {
  const sim = await simulate(source, operation);
  if (!rpc.Api.isSimulationError(sim)) throw new Error('This call should have been rejected.');
  const error = sim.error.split('\n')[0];
  if (!error.includes(`Error(${reason})`)) throw new Error(`Unexpected failure: ${error}`);
}

/** Invokes a function that needs authorization from an ML-DSA smart account. */
export async function pqCall(
  feePayer: Source,
  account: string,
  key: PqKey,
  contract: string,
  fn: string,
  args: xdr.ScVal[]
) {
  const recorded = await simulate(feePayer, call(contract, fn, args));
  if (rpc.Api.isSimulationError(recorded)) throw new Error(recorded.error.split('\n')[0]);
  const validUntil = (await server.getLatestLedger()).sequence + 100;

  const auth = await Promise.all(
    recorded.result!.auth.map((entry) =>
      authorizeEntry(
        entry,
        async (_preimage, payload) => ({
          signatureScVal: bytes(pqSign(key, payload, ACCOUNT_CONTEXT)),
          address: account,
        }),
        validUntil,
        PASSPHRASE,
        account
      )
    )
  );
  // Simulated again with the signature attached, so ML-DSA verification is budgeted.
  return soroban(feePayer, call(contract, fn, args, auth));
}

/** The key/value pairs in a contract's instance storage, as plain JS values. */
export async function instanceStorage(contract: string): Promise<Map<string, unknown>> {
  const entry = await server.getContractData(contract, xdr.ScVal.scvLedgerKeyContractInstance());
  // The SDK types this as a general ledger entry; it is a contract instance here.
  const data = entry.val as unknown as {
    contractData: { val: { instance: { storage: { key: xdr.ScVal; val: xdr.ScVal }[] } } };
  };
  const storage = new Map<string, unknown>();
  for (const item of data.contractData.val.instance.storage ?? []) {
    const key = scValToNative(item.key);
    storage.set(String(Array.isArray(key) ? key[0] : key), scValToNative(item.val));
  }
  return storage;
}
