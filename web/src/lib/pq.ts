import { ml_dsa65 } from '@noble/post-quantum/ml-dsa';
import { getMessage } from '@noble/post-quantum/utils';

export interface PqKey {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** Signing contexts. They must match `CONTEXT` in the contracts, or verification fails. */
export const RECOVERY_CONTEXT = 'LIFEBOAT-V1';
export const ACCOUNT_CONTEXT = 'LIFEBOAT-ACCOUNT-V1';

export const pqKeyFromSeed = (seed: Uint8Array): PqKey => ml_dsa65.keygen(seed);

export function pqKey(): PqKey {
  return pqKeyFromSeed(crypto.getRandomValues(new Uint8Array(32)));
}

/** FIPS 204 signature bound to a context string. */
export function pqSign(key: PqKey, message: Uint8Array, context: string): Uint8Array {
  const domain = getMessage(message, new TextEncoder().encode(context));
  return ml_dsa65.internal.sign(key.secretKey, domain);
}
