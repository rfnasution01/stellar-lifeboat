// A smart-contract wallet that only an ML-DSA key can control. After Q-Day it is the one place
// recovered assets can go, because ordinary Stellar accounts still rely on Ed25519.
import { StrKey } from '@stellar/stellar-sdk';
import { downloadJson, openSeed, sealSeed, type Sealed } from './backup';
import { addr, bytes, i128, pqCall, type Source } from './chain';
import { pqKeyFromSeed, type PqKey } from './pq';
import { balanceOrNull, type RecoveryConfig } from './recovery';
import { PQ_ACCOUNT_WASM, deploy } from './sandbox';

/** The file that carries the wallet's authority. The seed inside is passphrase-encrypted. */
export interface WalletFile extends Sealed {
  type: 'lifeboat-wallet';
  version: 1;
  /** The wallet's contract address (C…). */
  address: string;
}

/** `feePayer` only pays the network fee for creating the wallet. It gets no authority over it. */
export async function createQuantumWallet(feePayer: Source, passphrase: string) {
  const { seed, sealed } = await sealSeed(passphrase);
  const key = pqKeyFromSeed(seed);
  const { id } = await deploy(feePayer, PQ_ACCOUNT_WASM, [bytes(key.publicKey)]);
  const file: WalletFile = { type: 'lifeboat-wallet', version: 1, address: id, ...sealed };
  return { file, key };
}

export const downloadWalletFile = (file: WalletFile) =>
  downloadJson(file, `lifeboat-quantum-wallet-${file.address.slice(0, 6)}.json`);

export function parseWalletFile(text: string): WalletFile {
  let data: Partial<WalletFile>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a quantum wallet file.');
  }
  const complete = data.address && data.salt && data.iv && data.seed;
  if (data.type !== 'lifeboat-wallet' || data.version !== 1 || !complete) {
    throw new Error('This is not a quantum wallet file.');
  }
  return data as WalletFile;
}

export async function openWallet(file: WalletFile, passphrase: string): Promise<PqKey> {
  return pqKeyFromSeed(await openSeed(file, passphrase));
}

export const walletBalance = (source: Source, config: RecoveryConfig, address: string) =>
  balanceOrNull(source, config, address);

/** Moves tokens out of the quantum wallet. The wallet's key authorizes it, `feePayer` pays the fee. */
export async function sendFromWallet(
  feePayer: Source,
  config: RecoveryConfig,
  file: WalletFile,
  key: PqKey,
  to: string,
  units: bigint
) {
  if (!StrKey.isValidEd25519PublicKey(to) && !StrKey.isValidContract(to)) {
    throw new Error('That is not a wallet address (G… or C…).');
  }
  return pqCall(feePayer, file.address, key, config.asset, 'transfer', [
    addr(file.address),
    addr(to),
    i128(units * 10_000_000n),
  ]);
}
