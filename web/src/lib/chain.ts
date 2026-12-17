// Thin Testnet helpers: build, simulate, sign and submit.
import {
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { pqSign, type PqKey } from './pq';

const PASSPHRASE = Networks.TESTNET;
export const server = new rpc.Server('https://soroban-testnet.stellar.org');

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

async function build(source: Keypair, operations: xdr.Operation[]) {
  const account = await server.getAccount(source.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: '1000000',
    networkPassphrase: PASSPHRASE,
  });
  operations.forEach((op) => builder.addOperation(op));
  return builder.setTimeout(120).build();
}

async function send(tx: ReturnType<TransactionBuilder['build']>) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error('Testnet refused the transaction. Try again.');
  const result = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (result.status !== 'SUCCESS') throw new Error(`Transaction ${result.status}: ${sent.hash}`);
  return { hash: sent.hash, result };
}

/** Classic operations; `signers` covers operations with their own source account. */
export async function classic(
  source: Keypair,
  operations: xdr.Operation[],
  signers: Keypair[] = []
) {
  const tx = await build(source, operations);
  tx.sign(source, ...signers);
  return send(tx);
}

export async function soroban(source: Keypair, operation: xdr.Operation) {
  const tx = await server.prepareTransaction(await build(source, [operation]));
  tx.sign(source);
  return send(tx);
}

export async function simulate(source: Keypair, operation: xdr.Operation) {
  return server.simulateTransaction(await build(source, [operation]));
}

export async function read(source: Keypair, contract: string, fn: string, args: xdr.ScVal[]) {
  const sim = await simulate(source, call(contract, fn, args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result!.retval);
}

/** Throws unless the call is refused for the stated reason, e.g. "Contract, #4". */
export async function expectRejection(source: Keypair, operation: xdr.Operation, reason: string) {
  const sim = await simulate(source, operation);
  if (!rpc.Api.isSimulationError(sim)) throw new Error('This call should have been rejected.');
  const error = sim.error.split('\n')[0];
  if (!error.includes(`Error(${reason})`)) throw new Error(`Unexpected failure: ${error}`);
}

/** Invokes a function that needs authorization from an ML-DSA smart account. */
export async function pqCall(
  feePayer: Keypair,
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
  return soroban(feePayer, call(contract, fn, args, auth));
}
