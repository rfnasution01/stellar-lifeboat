import { useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import type { PqKey } from '../lib/pq';
import type { RecoveryConfig } from '../lib/recovery';
import {
  openWallet,
  parseWalletFile,
  sendFromWallet,
  walletBalance,
  type WalletFile,
} from '../lib/quantumWallet';
import type { Wallet } from '../lib/wallet';
import DropZone from './DropZone';
import Icon from './Icon';

interface Props {
  wallet: Wallet;
  config: RecoveryConfig;
  busy: string | null;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
}

const short = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;
const tokens = (stroops: bigint | null) => (Number(stroops ?? 0n) / 1e7).toLocaleString('en-US');

/** Open a quantum wallet file, see what it holds, and send assets out of it. */
export default function QuantumWalletPanel({ wallet, config, busy, run }: Props) {
  const [file, setFile] = useState<WalletFile | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [opened, setOpened] = useState<{ file: WalletFile; key: PqKey } | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [to, setTo] = useState('');
  const [units, setUnits] = useState('');
  const [sent, setSent] = useState(false);

  const load = async (address: string) =>
    setBalance(await walletBalance(wallet.source, config, address));

  if (!opened) {
    return (
      <section className="panel center">
        <DropZone
          label="Quantum wallet file"
          text={file ? 'Wallet file loaded' : 'Drop your quantum wallet file'}
          disabled={!!busy}
          onPick={(picked) =>
            void run('Reading the file', async () => setFile(parseWalletFile(await picked.text())))
          }
        />
        {file && (
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              void run('Opening your wallet', async () => {
                const key = await openWallet(file, passphrase);
                await load(file.address);
                setOpened({ file, key });
              });
            }}
          >
            <input
              type="password"
              aria-label="Wallet passphrase"
              placeholder="Passphrase"
              autoComplete="current-password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
            <button className="primary" disabled={!!busy || !passphrase}>
              Open
            </button>
          </form>
        )}
      </section>
    );
  }

  const valid = StrKey.isValidEd25519PublicKey(to.trim()) || StrKey.isValidContract(to.trim());

  return (
    <section className="panel center">
      <span className="choice-icon">
        <Icon name="shield" size={30} />
      </span>
      <span className="big">
        {tokens(balance)} {config.assetCode}
      </span>
      <span className="pill">Quantum-safe wallet {short(opened.file.address)}</span>
      <button
        className="refresh"
        onClick={() => run('Refreshing', () => load(opened.file.address))}
        disabled={!!busy}
      >
        <Icon name="refresh" size={16} />
        Refresh
      </button>

      <form
        className="send"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(false);
          void run('Sending', async () => {
            await sendFromWallet(
              wallet.source,
              config,
              opened.file,
              opened.key,
              to.trim(),
              BigInt(units)
            );
            setSent(true);
            await load(opened.file.address);
          });
        }}
      >
        <input
          aria-label="Send to"
          placeholder="Send to (G… or C…)"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <input
          aria-label="Amount to send"
          placeholder="Amount"
          inputMode="numeric"
          value={units}
          onChange={(e) => setUnits(e.target.value.replace(/\D/g, ''))}
        />
        <button className="primary" disabled={!!busy || !valid || !Number(units)}>
          Send
        </button>
      </form>
      {sent && <p className="good">Sent.</p>}
      <small>The receiver must be able to hold {config.assetCode}.</small>
    </section>
  );
}
