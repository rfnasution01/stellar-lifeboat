// Reading and using an issuer's recovery contract as an investor.
import { Asset, Operation, StrKey, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { addr, bytes, call, classic, read, server, simulate, soroban, type Source } from './chain';
import { pqSign, type PqKey } from './pq';

export interface RecoveryConfig {
  contract: string;
  asset: string;
  assetCode: string;
  assetIssuer: string;
  issuer: string;
  delaySeconds: number;
  qday: boolean;
}

export interface PendingRequest {
  destination: string;
  /** Unix seconds, set once the issuer has approved. */
  readyAt: number | null;
  objected: boolean;
}

export interface HolderStatus {
  /** `null` while the account has no trustline for the asset. */
  balance: bigint | null;
  registered: boolean;
  /** True when the issuer's asset contract has blocked this account (after Q-Day). */
  frozen: boolean;
  request: PendingRequest | null;
}

/** Messages for the recovery contract's own errors. Only for calls that touch no other contract. */
const CONTRACT_ERRORS: Record<number, string> = {
  1: 'No backup is registered for that wallet.',
  2: 'That wallet already has a backup key.',
  3: 'There is no request to act on.',
  4: 'The issuer has not approved this yet.',
  5: 'The waiting period is not over yet.',
  6: 'That request names a different destination.',
  7: 'You already objected to this request.',
  8: 'Q-Day is on, so this is now closed.',
  9: 'Q-Day is not on for this asset.',
  10: 'After Q-Day, assets can only go to a quantum-safe contract wallet. Ask your issuer.',
  11: 'There is nothing to recover.',
  12: 'The new wallet must be different from the old one.',
};

export function explain(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  const code = message.match(/Error\(Contract, #(\d+)\)/)?.[1];
  return new Error((code && CONTRACT_ERRORS[Number(code)]) || message);
}

/** Reads the contract's settings straight from its ledger entry. */
export async function loadConfig(source: Source, contract: string): Promise<RecoveryConfig> {
  if (!StrKey.isValidContract(contract)) throw new Error('That is not a contract ID (C…).');
  const missing = 'No Lifeboat recovery contract was found at this ID on Testnet.';

  const entry = await server
    .getContractData(contract, xdr.ScVal.scvLedgerKeyContractInstance())
    .catch(() => {
      throw new Error(missing);
    });
  const settings = new Map<string, unknown>();
  // The SDK types this as a general ledger entry; it is a contract instance here.
  const data = entry.val as unknown as {
    contractData: { val: { instance: { storage: { key: xdr.ScVal; val: xdr.ScVal }[] } } };
  };
  for (const item of data.contractData.val.instance.storage) {
    settings.set(String(scValToNative(item.key)[0]), scValToNative(item.val));
  }
  const asset = settings.get('Asset');
  if (typeof asset !== 'string' || !settings.has('Delay')) throw new Error(missing);

  const name: string = await read(source, asset, 'name', []);
  const [assetCode, assetIssuer] = name.split(':');
  return {
    contract,
    asset,
    assetCode,
    assetIssuer,
    issuer: String(settings.get('Issuer')),
    delaySeconds: Number(settings.get('Delay')),
    qday: Boolean(settings.get('QDay')),
  };
}

/** `null` means the account cannot hold the asset yet (no trustline). */
export async function balanceOrNull(
  source: Source,
  config: RecoveryConfig,
  owner: string
): Promise<bigint | null> {
  const sim = await simulate(source, call(config.asset, 'balance', [addr(owner)]));
  if (!rpc.Api.isSimulationError(sim)) return scValToNative(sim.result!.retval);
  if (sim.error.includes('Error(Contract, #13)')) return null; // trustline missing
  throw new Error(sim.error.split('\n')[0]);
}

export async function holderStatus(
  source: Source,
  config: RecoveryConfig,
  holder: string
): Promise<HolderStatus> {
  const [balance, record, request, authorized] = await Promise.all([
    balanceOrNull(source, config, holder),
    read(source, config.contract, 'holder', [addr(holder)]),
    read(source, config.contract, 'request', [addr(holder)]),
    // No trustline means nothing to block, so a failed lookup counts as not frozen.
    read(source, config.asset, 'authorized', [addr(holder)]).catch(() => true),
  ]);
  return {
    balance,
    registered: Boolean(record),
    frozen: authorized === false,
    request: request
      ? {
          destination: request.destination,
          readyAt: request.ready_at == null ? null : Number(request.ready_at),
          objected: request.objected,
        }
      : null,
  };
}

export async function addTrustline(source: Source, config: RecoveryConfig) {
  const asset = new Asset(config.assetCode, config.assetIssuer);
  return classic(source, [Operation.changeTrust({ asset })]);
}

export async function register(
  source: Source,
  config: RecoveryConfig,
  holder: string,
  key: PqKey
) {
  const args = [addr(holder), bytes(key.publicKey)];
  const message = await read(source, config.contract, 'register_message', args);
  const proof = bytes(pqSign(key, message, 'LIFEBOAT-V1'));
  return soroban(source, call(config.contract, 'register', [...args, proof])).catch((err) => {
    throw explain(err);
  });
}

/** `feePayer` needs no authority: the backup key signature is what counts. */
export async function requestRecovery(
  feePayer: Source,
  config: RecoveryConfig,
  holder: string,
  destination: string,
  key: PqKey
) {
  const args = [addr(holder), addr(destination)];
  const message = await read(feePayer, config.contract, 'request_message', args);
  const signature = bytes(pqSign(key, message, 'LIFEBOAT-V1'));
  return soroban(feePayer, call(config.contract, 'request_recovery', [...args, signature])).catch(
    (err) => {
      if (String(err).includes('Crypto')) {
        throw new Error('This backup file is not the one registered for that account.');
      }
      throw explain(err);
    }
  );
}

export const objectToRequest = (source: Source, config: RecoveryConfig, holder: string) =>
  soroban(source, call(config.contract, 'object', [addr(holder)])).catch((err) => {
    throw explain(err);
  });

export const executeRecovery = (source: Source, config: RecoveryConfig, holder: string) =>
  soroban(source, call(config.contract, 'execute', [addr(holder)]));
