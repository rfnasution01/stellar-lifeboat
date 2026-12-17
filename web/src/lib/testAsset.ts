// A disposable issuer, so the investor pages can be tried before a real issuer exists.
// The issuer's key is kept in this browser only, and is worth nothing outside Testnet.
import { addr, pqCall } from './chain';
import { Keypair } from '@stellar/stellar-sdk';
import type { PqKey } from './pq';
import { createSandbox, type Log } from './sandbox';
import type { RecoveryConfig } from './recovery';
import type { Wallet } from './wallet';

const STORE = 'lifeboat-test-issuer';

interface TestIssuer {
  contract: string;
  issuerAccount: string;
  relayerSecret: string;
  publicKey: number[];
  secretKey: number[];
}

export async function createTestAsset(wallet: Wallet, log: Log): Promise<string> {
  const box = await createSandbox(log, wallet.source);
  const saved: TestIssuer = {
    contract: box.recovery,
    issuerAccount: box.issuerAccount,
    relayerSecret: box.relayer.secret(),
    publicKey: Array.from(box.issuerKey.publicKey),
    secretKey: Array.from(box.issuerKey.secretKey),
  };
  localStorage.setItem(STORE, JSON.stringify(saved));
  return box.recovery;
}

function load(contract: string): TestIssuer | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as TestIssuer | null;
    return saved?.contract === contract ? saved : null;
  } catch {
    return null;
  }
}

export const isTestIssuer = (contract: string) => load(contract) !== null;

export async function approveAsTestIssuer(
  config: RecoveryConfig,
  holder: string,
  destination: string
) {
  const issuer = load(config.contract);
  if (!issuer) throw new Error('This browser does not hold the issuer key for this asset.');
  const key: PqKey = {
    publicKey: Uint8Array.from(issuer.publicKey),
    secretKey: Uint8Array.from(issuer.secretKey),
  };
  return pqCall(
    Keypair.fromSecret(issuer.relayerSecret),
    issuer.issuerAccount,
    key,
    config.contract,
    'approve',
    [addr(holder), addr(destination)]
  );
}
