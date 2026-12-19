// The backup key file: the ML-DSA seed, encrypted with the investor's passphrase.
import { pqKeyFromSeed, type PqKey } from './pq';

export const MIN_PASSPHRASE = 10;
const ITERATIONS = 600_000;

export interface BackupFile {
  type: 'lifeboat-backup';
  version: 1;
  /** Public details, so recovery needs nothing but this file and the passphrase. */
  contract: string;
  holder: string;
  salt: string;
  iv: string;
  seed: string;
}

type Bytes = Uint8Array<ArrayBuffer>;

export const toHex = (value: Uint8Array) =>
  Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex: string): Bytes =>
  new Uint8Array((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

async function deriveKey(passphrase: string, salt: Bytes) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** A new random seed, and the same seed encrypted for storing in a file. */
export async function sealSeed(passphrase: string) {
  const seed = random(32);
  const salt = random(16);
  const iv = random(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await deriveKey(passphrase, salt),
    seed
  );
  return {
    seed,
    sealed: { salt: toHex(salt), iv: toHex(iv), seed: toHex(new Uint8Array(encrypted)) },
  };
}

export type Sealed = Pick<BackupFile, 'salt' | 'iv' | 'seed'>;

export async function openSeed(file: Sealed, passphrase: string): Promise<Uint8Array> {
  try {
    const seed = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromHex(file.iv) },
      await deriveKey(passphrase, fromHex(file.salt)),
      fromHex(file.seed)
    );
    return new Uint8Array(seed);
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged.');
  }
}

export async function createBackup(contract: string, holder: string, passphrase: string) {
  const { seed, sealed } = await sealSeed(passphrase);
  const file: BackupFile = { type: 'lifeboat-backup', version: 1, contract, holder, ...sealed };
  return { file, key: pqKeyFromSeed(seed) };
}

/**
 * Parses a key file and checks its type, version and required fields, so every file kind
 * (backup, issuer, wallet) shares one reader and one error.
 */
export function parseSealedFile<T extends Sealed & { type: string; version: 1 }>(
  text: string,
  type: T['type'],
  required: (keyof T)[],
  notFound: string
): T {
  let data: Partial<T>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(notFound);
  }
  const complete = [...required, 'salt', 'iv', 'seed'].every((field) => data[field as keyof T]);
  if (data.type !== type || data.version !== 1 || !complete) throw new Error(notFound);
  return data as T;
}

/** Decrypts a key file's seed and derives the ML-DSA key from it. */
export async function openKey(file: Sealed, passphrase: string): Promise<PqKey> {
  return pqKeyFromSeed(await openSeed(file, passphrase));
}

export const parseBackup = (text: string) =>
  parseSealedFile<BackupFile>(
    text,
    'lifeboat-backup',
    ['contract', 'holder'],
    'This is not a Lifeboat backup file.'
  );

export function downloadJson(data: object, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export const downloadBackup = (file: BackupFile) =>
  downloadJson(file, `lifeboat-backup-${file.holder.slice(0, 6)}.json`);
