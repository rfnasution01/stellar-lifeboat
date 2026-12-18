// The issuer's side: create a recoverable asset, then review what investors ask for.
import { Keypair, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { downloadJson, openSeed, sealSeed, type Sealed } from './backup';
import { addr, call, fund, i128, pqCall, server, soroban } from './chain';
import { pqKeyFromSeed, type PqKey } from './pq';
import {
  explain,
  holderStatus,
  loadConfig,
  type HolderStatus,
  type RecoveryConfig,
} from './recovery';
import { launchAsset, type Log } from './sandbox';

/** The file that carries the issuer's authority. The seed inside is passphrase-encrypted. */
export interface IssuerFile extends Sealed {
  type: 'lifeboat-issuer';
  version: 1;
  contract: string;
  code: string;
}

export interface IssuerSession {
  key: PqKey;
  config: RecoveryConfig;
  /** Pays fees only. Testnet funds it for free. */
  relayer: Keypair;
}

export interface Request {
  holder: string;
  status: HolderStatus;
}

async function newRelayer() {
  const relayer = Keypair.random();
  await fund(relayer.publicKey());
  return relayer;
}

export async function createAsset(
  code: string,
  delaySeconds: number,
  passphrase: string,
  log: Log
) {
  if (!/^[A-Za-z0-9]{1,12}$/.test(code)) {
    throw new Error('Use 1 to 12 letters or numbers for the asset code.');
  }
  const { seed, sealed } = await sealSeed(passphrase);
  const relayer = await newRelayer();
  const key = pqKeyFromSeed(seed);
  const launched = await launchAsset(relayer, { code, delaySeconds, issuerKey: key }, log);

  const file: IssuerFile = {
    type: 'lifeboat-issuer',
    version: 1,
    contract: launched.recovery,
    code,
    ...sealed,
  };
  const session: IssuerSession = {
    key,
    relayer,
    config: await loadConfig(relayer, launched.recovery),
  };
  return { file, session };
}

export const downloadIssuerFile = (file: IssuerFile) =>
  downloadJson(file, `lifeboat-issuer-${file.code}.json`);

export function parseIssuerFile(text: string): IssuerFile {
  let data: Partial<IssuerFile>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not an issuer key file.');
  }
  const complete = data.contract && data.code && data.salt && data.iv && data.seed;
  if (data.type !== 'lifeboat-issuer' || data.version !== 1 || !complete) {
    throw new Error('This is not an issuer key file.');
  }
  return data as IssuerFile;
}

/** Checks the key against the issuer account on-chain before trusting the file. */
export async function signIn(file: IssuerFile, passphrase: string): Promise<IssuerSession> {
  const key = pqKeyFromSeed(await openSeed(file, passphrase));
  const relayer = await newRelayer();
  const config = await loadConfig(relayer, file.contract);

  const entry = await server.getContractData(
    config.issuer,
    xdr.ScVal.scvLedgerKeyContractInstance()
  );
  const data = entry.val as unknown as {
    contractData: { val: { instance: { storage: { val: xdr.ScVal }[] } } };
  };
  const onChain: Uint8Array = scValToNative(data.contractData.val.instance.storage[0].val);
  if (onChain.join() !== key.publicKey.join()) {
    throw new Error('This key does not control that asset.');
  }
  return { key, relayer, config };
}

/**
 * Investors who registered or asked for recovery, from recent contract events. RPC nodes keep
 * about 7 days of events, so older ones are added by address.
 */
export async function recentHolders(contract: string): Promise<string[]> {
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [contract] }];
  const { oldestLedger } = await server.getHealth();
  // A small margin, because the oldest ledger moves while we read.
  let page = await server.getEvents({ startLedger: oldestLedger + 20, filters, limit: 100 });
  const holders = new Set<string>();

  for (let i = 0; i < 40; i++) {
    for (const event of page.events) {
      const [name, holder] = event.topic.map((topic) => scValToNative(topic));
      if (name === 'registered' || name === 'recovery_requested') holders.add(String(holder));
    }
    // A cursor holds the ledger number in its upper 32 bits.
    const reached = Number(BigInt(page.cursor.split('-')[0]) >> 32n);
    if (reached >= page.latestLedger - 1) break;
    page = await server.getEvents({ cursor: page.cursor, filters, limit: 100 });
  }
  return [...holders];
}

export async function loadRequests(session: IssuerSession, holders: string[]): Promise<Request[]> {
  return Promise.all(
    holders.map(async (holder) => ({
      holder,
      status: await holderStatus(session.relayer, session.config, holder),
    }))
  );
}

const act = (session: IssuerSession, fn: string, args: xdr.ScVal[]) =>
  pqCall(session.relayer, session.config.issuer, session.key, session.config.contract, fn, args);

export const approve = (session: IssuerSession, holder: string, destination: string) =>
  act(session, 'approve', [addr(holder), addr(destination)]).catch((err) => {
    throw explain(err);
  });

export const reject = (session: IssuerSession, holder: string) =>
  act(session, 'reject', [addr(holder)]).catch((err) => {
    throw explain(err);
  });

/** Anyone may call this once Q-Day is on, so it needs no issuer signature. */
export const freezeHolder = (session: IssuerSession, holder: string) =>
  soroban(session.relayer, call(session.config.contract, 'freeze', [addr(holder)])).catch(
    (err) => {
      throw explain(err);
    }
  );

export const send = (session: IssuerSession, to: string, units: bigint) =>
  act(session, 'mint', [addr(to), i128(units * 10_000_000n)]);

export const declareQDay = (session: IssuerSession) => act(session, 'declare_qday', []);
