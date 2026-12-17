import { useEffect, useRef } from 'react';
import { isOnTestnet, type WalletSetupNeeded } from '../lib/wallet';

const STORE_URL =
  'https://chromewebstore.google.com/detail/varial-wallet/bcacfldlkkdogcmkkibnjlakofdplcbk';

interface Props {
  reason: WalletSetupNeeded['reason'];
  onClose: () => void;
  onReady: () => void;
  onTemporary: () => void;
}

export default function WalletHelp({ reason, onClose, onReady, onTemporary }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  // The wallet API cannot switch networks for the user, so watch until they have.
  useEffect(() => {
    if (reason !== 'network') return;
    const timer = window.setInterval(async () => {
      if (await isOnTestnet()) {
        window.clearInterval(timer);
        ready.current();
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [reason]);

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} aria-labelledby="wallet-help">
      {reason === 'network' ? (
        <>
          <h2 id="wallet-help">Switch your wallet to Testnet</h2>
          <p>Lifeboat runs on Stellar’s test network, so no real money is involved.</p>
          <ol>
            <li>
              Click the <b>Varial (Freighter)</b> icon in your browser toolbar. If you can’t see it,
              look under the puzzle-piece icon.
            </li>
            <li>
              Open the network menu: click the current network name (usually <b>Main Net</b>).
            </li>
            <li>
              Choose <b>Test Net</b>.
            </li>
          </ol>
          <p className="waiting">
            <span className="spinner" /> Waiting for the switch. This page continues by itself.
          </p>
        </>
      ) : (
        <>
          <h2 id="wallet-help">Install the wallet extension</h2>
          <ol>
            <li>
              <a href={STORE_URL} target="_blank" rel="noreferrer">
                Add Varial (formerly Freighter) to your browser ↗
              </a>
            </li>
            <li>Open it and create a wallet.</li>
            <li>Reload this page, then connect again.</li>
          </ol>
        </>
      )}
      <div className="buttons">
        <button onClick={onTemporary}>Use a temporary wallet instead</button>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </div>
    </dialog>
  );
}
