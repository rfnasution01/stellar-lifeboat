import { useState } from 'react';
import { MIN_PASSPHRASE } from '../lib/backup';
import type { Source } from '../lib/chain';
import {
  createQuantumWallet,
  downloadWalletFile,
  openWallet,
  parseWalletFile,
  type WalletFile,
} from '../lib/quantumWallet';
import DropZone from './DropZone';
import Icon from './Icon';
import Requirements from './Requirements';

interface Props {
  /** Pays the fee for creating the wallet. */
  feePayer: Source;
  busy: string | null;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
  onReady: (address: string) => void;
}

/** After Q-Day, recovered assets need a quantum-safe wallet. This makes one, then checks the file. */
export default function QuantumWalletSetup({ feePayer, busy, run, onReady }: Props) {
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [made, setMade] = useState<WalletFile | null>(null);

  const create = () =>
    run('Creating your quantum-safe wallet', async () => {
      const { file } = await createQuantumWallet(feePayer, passphrase);
      downloadWalletFile(file);
      setMade(file);
    });

  // The file is the only way to use the assets that arrive here, so prove it was saved.
  const confirm = (picked: File) =>
    run('Checking the file', async () => {
      const file = parseWalletFile(await picked.text());
      if (file.address !== made!.address) {
        throw new Error('Wrong file. Choose the one you just downloaded.');
      }
      await openWallet(file, passphrase);
      onReady(file.address);
    });

  if (made) {
    return (
      <>
        <h3>Check your wallet file</h3>
        <DropZone
          label="Quantum wallet file to confirm"
          text="Drop the file you just downloaded"
          disabled={!!busy}
          onPick={confirm}
        />
        <button className="link" onClick={() => downloadWalletFile(made)}>
          Download it again
        </button>
      </>
    );
  }

  const ready = passphrase.length >= MIN_PASSPHRASE && passphrase === repeat;

  return (
    <>
      <span className="choice-icon">
        <Icon name="shield" size={30} />
      </span>
      <h3>Create a quantum-safe wallet</h3>
      <p>Q-Day is on, so your assets must go to a wallet only a quantum-safe key can open.</p>
      <input
        type="password"
        aria-label="Wallet passphrase"
        placeholder={`Passphrase (${MIN_PASSPHRASE}+ characters)`}
        autoComplete="new-password"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
      />
      <input
        type="password"
        aria-label="Repeat wallet passphrase"
        placeholder="Repeat passphrase"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Requirements
        items={[
          { ok: passphrase.length >= MIN_PASSPHRASE, label: `At least ${MIN_PASSPHRASE} characters` },
          { ok: passphrase.length > 0 && passphrase === repeat, label: 'Both passphrases match' },
        ]}
      />
      <button className="primary" onClick={create} disabled={!!busy || !ready}>
        Create wallet
      </button>
      <small>You will download a file. Without it and the passphrase, the assets cannot be used.</small>
    </>
  );
}
