// The investor's wallet: the Freighter extension, or a temporary Testnet key for trying things out.
import {
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api';
import { Keypair, Networks, StrKey, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { fund, type Source } from './chain';

export interface Wallet {
  kind: 'freighter' | 'temporary';
  address: string;
  source: Source;
}

/** Testnet only. A wallet that cannot be funded can still connect; it just cannot pay fees. */
const fundQuietly = (address: string) => fund(address).catch(() => undefined);

/** Problems the user can fix themselves, so the page can walk them through it. */
export class WalletSetupNeeded extends Error {
  constructor(readonly reason: 'missing' | 'network') {
    super(
      reason === 'missing'
        ? 'The Freighter extension was not found.'
        : 'Freighter is not on Testnet. Switch its network, then try again.'
    );
  }
}

export async function isOnTestnet() {
  const network = await getNetworkDetails();
  return network.networkPassphrase === Networks.TESTNET;
}

export async function connectFreighter(): Promise<Wallet> {
  if (!(await isConnected()).isConnected) throw new WalletSetupNeeded('missing');
  const access = await requestAccess();
  if (access.error || !StrKey.isValidEd25519PublicKey(access.address)) {
    throw new Error('Freighter did not share an address. Unlock it and allow this site.');
  }
  if (!(await isOnTestnet())) throw new WalletSetupNeeded('network');
  const { address } = access;
  await fundQuietly(address);

  return {
    kind: 'freighter',
    address,
    source: {
      publicKey: () => address,
      async signExternally(tx: Transaction) {
        // The user may have switched networks since connecting.
        if (!(await isOnTestnet())) throw new WalletSetupNeeded('network');
        const result = await signTransaction(tx.toXDR(), {
          networkPassphrase: Networks.TESTNET,
          address,
        });
        if (result.error) throw new Error('The transaction was not signed in Freighter.');
        return TransactionBuilder.fromXDR(result.signedTxXdr, Networks.TESTNET) as Transaction;
      },
    },
  };
}

const STORE = 'lifeboat-temporary-wallet';

/** Kept for this browser tab only, so a reload does not lose the account. */
export async function temporaryWallet(fresh = false): Promise<Wallet> {
  const saved = fresh ? null : sessionStorage.getItem(STORE);
  const keypair = saved ? Keypair.fromSecret(saved) : Keypair.random();
  sessionStorage.setItem(STORE, keypair.secret());
  await fundQuietly(keypair.publicKey());
  return { kind: 'temporary', address: keypair.publicKey(), source: keypair };
}
