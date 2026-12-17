import { useEffect, useRef } from 'react';
import { connectFreighter, temporaryWallet, type Wallet } from '../lib/wallet';
import Icon from './Icon';

interface Props {
  wallet: Wallet | null;
  busy: boolean;
  error: string | null;
  onPick: (make: () => Promise<Wallet>) => void;
  onDisconnect: () => void;
  onClose: () => void;
}

export default function ConnectDialog(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="dialog" onClose={props.onClose} aria-labelledby="connect-title">
      <div className="row">
        <h2 id="connect-title">{props.wallet ? 'Your wallet' : 'Connect a wallet'}</h2>
        <button className="link" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>

      {props.wallet && <code className="address">{props.wallet.address}</code>}

      <button className="option" disabled={props.busy} onClick={() => props.onPick(connectFreighter)}>
        <Icon name="wallet" />
        <span>
          <b>Varial (Freighter)</b>
          <small>Browser extension</small>
        </span>
      </button>
      <button
        className="option"
        disabled={props.busy}
        onClick={() => props.onPick(() => temporaryWallet())}
      >
        <Icon name="key" />
        <span>
          <b>Temporary wallet</b>
          <small>Nothing to install. For testing.</small>
        </span>
      </button>

      <div className="row">
        <button
          className="link"
          disabled={props.busy}
          onClick={() => props.onPick(() => temporaryWallet(true))}
        >
          New temporary wallet
        </button>
        {props.wallet && (
          <button className="link" onClick={props.onDisconnect}>
            Disconnect
          </button>
        )}
      </div>

      {props.busy && (
        <p className="busy">
          <span className="spinner" /> Connecting…
        </p>
      )}
      {props.error && (
        <p className="alert bad" role="alert">
          {props.error}
        </p>
      )}
    </dialog>
  );
}
