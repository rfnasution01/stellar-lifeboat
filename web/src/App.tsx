import { useRef, useState } from 'react';
import { addr, call, expectRejection, i128, pqCall, read, soroban } from './lib/chain';
import { pqKey } from './lib/pq';
import {
  DELAY_SECONDS,
  balanceOf,
  createSandbox,
  deployNewWallet,
  registerBackup,
  signedRequest,
  type Sandbox,
} from './lib/sandbox';

type Step = 'start' | 'register' | 'incident' | 'request' | 'approve' | 'execute' | 'done';
type Incident = 'lost' | 'qday';

interface Entry {
  label: string;
  hash?: string;
  rejected?: boolean;
}

const STEPS: Array<{ id: Step; title: string }> = [
  { id: 'start', title: 'Set up' },
  { id: 'register', title: 'Register backup' },
  { id: 'incident', title: 'Trouble' },
  { id: 'request', title: 'Request' },
  { id: 'approve', title: 'Approve' },
  { id: 'execute', title: 'Recover' },
];

const short = (id: string) => `${id.slice(0, 5)}…${id.slice(-5)}`;
const tbill = (stroops: bigint) => (Number(stroops) / 1e7).toLocaleString('en-US');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function App() {
  const box = useRef<Sandbox | null>(null);
  const [step, setStep] = useState<Step>('start');
  const [incident, setIncident] = useState<Incident>('lost');
  const [wallet, setWallet] = useState<string | null>(null);
  const [balances, setBalances] = useState<{ old: bigint; next: bigint }>({ old: 0n, next: 0n });
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);

  const log = (label: string, hash?: string) =>
    setEntries((list) => [...list, { label, hash }]);
  const logRejected = (label: string) =>
    setEntries((list) => [...list, { label, rejected: true }]);

  /** Runs one action with a busy label, and reports failures without losing progress. */
  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function refresh(destination = wallet) {
    const sandbox = box.current!;
    setBalances({
      old: await balanceOf(sandbox, sandbox.holder.publicKey()),
      next: destination ? await balanceOf(sandbox, destination) : 0n,
    });
  }

  const start = () =>
    run('Building your sandbox on Testnet (about a minute)', async () => {
      setEntries([]);
      setWallet(null);
      box.current = await createSandbox(log);
      await refresh(null);
      setStep('register');
    });

  const register = () =>
    run('Registering the backup key', async () => {
      await registerBackup(box.current!, log);
      setStep('incident');
    });

  const loseKey = () => {
    setIncident('lost');
    log('The investor lost their account key. It is not used again.');
    setStep('request');
  };

  const startQDay = () =>
    run('Declaring Q-Day and freezing the investor', async () => {
      const b = box.current!;
      setIncident('qday');
      const declared = await pqCall(
        b.relayer,
        b.issuerAccount,
        b.issuerKey,
        b.recovery,
        'declare_qday',
        []
      );
      log('Issuer declares Q-Day', declared.hash);
      const frozen = await soroban(
        b.relayer,
        call(b.recovery, 'freeze', [addr(b.holder.publicKey())])
      );
      log('Balance frozen (anyone may do this)', frozen.hash);
      await expectRejection(
        b.holder,
        call(b.asset, 'transfer', [
          addr(b.holder.publicKey()),
          addr(b.issuerAccount),
          i128(10_000_000n),
        ]),
        'Contract, #11'
      );
      logRejected('Thief with a forged account signature tries to move the funds');
      setStep('request');
    });

  const request = () =>
    run('Creating a new wallet and requesting recovery', async () => {
      const b = box.current!;
      const { id } = await deployNewWallet(b, log);
      setWallet(id);
      await expectRejection(
        b.relayer,
        call(b.recovery, 'request_recovery', await signedRequest(b, id, pqKey())),
        'Crypto, InvalidInput'
      );
      logRejected('Request signed with the wrong key');
      const sent = await soroban(
        b.relayer,
        call(b.recovery, 'request_recovery', await signedRequest(b, id, b.backupKey))
      );
      log('Recovery requested with the backup key only', sent.hash);
      setStep('approve');
    });

  const approve = () =>
    run('Issuer is approving', async () => {
      const b = box.current!;
      const execute = call(b.recovery, 'execute', [addr(b.holder.publicKey())]);
      await expectRejection(b.relayer, execute, 'Contract, #4');
      logRejected('Moving the funds before approval');

      const args = [addr(b.holder.publicKey()), addr(wallet!)];
      const sent = await pqCall(
        b.relayer,
        b.issuerAccount,
        b.issuerKey,
        b.recovery,
        'approve',
        args
      );
      log('Issuer approves with its ML-DSA key', sent.hash);
      await expectRejection(b.relayer, execute, 'Contract, #5');
      logRejected('Moving the funds during the waiting period');

      const pending = await read(b.relayer, b.recovery, 'request', [addr(b.holder.publicKey())]);
      // A few extra seconds because ledger time trails the browser clock.
      const until = Number(pending.ready_at) * 1000 + 8_000;
      setStep('execute');
      void (async () => {
        while (Date.now() < until) {
          setCountdown(Math.ceil((until - Date.now()) / 1000));
          await sleep(500);
        }
        setCountdown(0);
      })();
    });

  const execute = () =>
    run('Clawing back and re-issuing', async () => {
      const b = box.current!;
      const sent = await soroban(
        b.relayer,
        call(b.recovery, 'execute', [addr(b.holder.publicKey())])
      );
      log('Balance moved to the new wallet', sent.hash);
      await refresh();
      setStep('done');
    });

  const restart = () => {
    box.current = null;
    setStep('start');
    setEntries([]);
    setWallet(null);
    setError(null);
    setBalances({ old: 0n, next: 0n });
  };

  const current = STEPS.findIndex((s) => s.id === step);
  const sandbox = box.current;
  const oldState =
    step === 'done' ? 'Emptied' : incident === 'qday' && current > 2 ? 'Frozen' : current > 2 ? 'Key lost' : 'Active';

  return (
    <main className="wrap">
      <header className="hero">
        <p className="brand">LIFEBOAT</p>
        <h1>
          Lost the key? <em>Keep the asset.</em>
        </h1>
        <p>
          Account recovery for tokenized assets on Stellar, using a backup post-quantum key that
          still works if Ed25519 is broken. Try the whole flow below: real Testnet transactions, no
          wallet needed.
        </p>
      </header>

      <ol className="steps" aria-label="Progress">
        {STEPS.map((s, i) => {
          const done = step === 'done' || i < current;
          return (
            <li key={s.id} className={done ? 'done' : i === current ? 'active' : ''}>
              <span>{done ? '✓' : i + 1}</span>
              {s.title}
            </li>
          );
        })}
      </ol>

      <section className="wallets">
        <Wallet
          title="Investor's account"
          kind="Ed25519"
          id={sandbox?.holder.publicKey()}
          balance={tbill(balances.old)}
          state={sandbox ? oldState : 'Not created'}
          tone={oldState === 'Active' ? 'ok' : oldState === 'Frozen' ? 'bad' : 'warn'}
        />
        <span className="arrow" aria-hidden="true">
          →
        </span>
        <Wallet
          title="New wallet"
          kind="ML-DSA-65"
          id={wallet ?? undefined}
          balance={tbill(balances.next)}
          state={step === 'done' ? 'Recovered' : wallet ? 'Waiting' : 'Not created'}
          tone={step === 'done' ? 'ok' : 'idle'}
        />
      </section>

      <section className="panel" aria-live="polite">
        {step === 'start' && (
          <Action
            title="Set up a private sandbox"
            text="Creates an issuer, a test treasury-bill asset, the contracts and an investor holding 1,000 TBILL. Everything is new and only yours."
          >
            <button className="primary" onClick={start} disabled={!!busy}>
              Start the demo
            </button>
          </Action>
        )}
        {step === 'register' && (
          <Action
            title="The investor registers a backup key"
            text="While everything is fine, they bind an ML-DSA key to their account. Both the account and the new key must sign."
          >
            <button className="primary" onClick={register} disabled={!!busy}>
              Register backup key
            </button>
          </Action>
        )}
        {step === 'incident' && (
          <Action
            title="Something goes wrong. What happens?"
            text="Pick a scenario. Both end with the same recovery."
          >
            <button className="primary" onClick={loseKey} disabled={!!busy}>
              The investor loses the key
            </button>
            <button onClick={startQDay} disabled={!!busy}>
              Q-Day: Ed25519 is broken
            </button>
          </Action>
        )}
        {step === 'request' && (
          <Action
            title="Ask for recovery using only the backup key"
            text="The investor creates a new ML-DSA wallet and signs a request that names it. We also try a wrong key, to show it is refused."
          >
            <button className="primary" onClick={request} disabled={!!busy}>
              Request recovery
            </button>
          </Action>
        )}
        {step === 'approve' && (
          <Action
            title="The issuer reviews and approves"
            text={`You now act as the issuer. Approval starts a ${DELAY_SECONDS}-second waiting period (a real issuer would use days).`}
          >
            <button className="primary" onClick={approve} disabled={!!busy}>
              Approve as issuer
            </button>
          </Action>
        )}
        {step === 'execute' && (
          <Action
            title="Move the balance"
            text="After the waiting period anyone can execute. The contract claws back from the old account and mints to the new wallet."
          >
            <button className="primary" onClick={execute} disabled={!!busy || countdown > 0}>
              {countdown > 0 ? `Available in ${countdown}s` : 'Execute recovery'}
            </button>
          </Action>
        )}
        {step === 'done' && (
          <Action
            title="Recovered"
            text={`The investor's 1,000 TBILL are now controlled by their new post-quantum wallet. ${
              incident === 'qday'
                ? 'No Ed25519 signature was trusted to get them there.'
                : 'The lost key was never needed.'
            }`}
          >
            <button className="primary" onClick={restart}>
              Run it again
            </button>
          </Action>
        )}

        {busy && (
          <p className="busy">
            <span className="spinner" /> {busy}…
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}{' '}
            <button onClick={restart} className="link">
              Start over
            </button>
          </p>
        )}
      </section>

      {entries.length > 0 && (
        <section className="log">
          <h2>What happened on-chain</h2>
          <ul>
            {entries.map((entry, i) => (
              <li key={i} className={entry.rejected ? 'rejected' : ''}>
                <span>
                  {entry.rejected && <b>Rejected</b>}
                  {entry.label}
                </span>
                {entry.hash && (
                  <a
                    href={`https://stellar.expert/explorer/testnet/tx/${entry.hash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {entry.hash.slice(0, 8)} ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
          <p className="note">Rejected calls are checked by simulation, so they have no hash.</p>
        </section>
      )}

      <footer>
        Testnet only and unaudited. The issuer stays a trusted party. Lifeboat protects ownership
        records, not the Stellar network itself.
      </footer>
    </main>
  );
}

function Wallet(props: {
  title: string;
  kind: string;
  id?: string;
  balance: string;
  state: string;
  tone: 'ok' | 'warn' | 'bad' | 'idle';
}) {
  const tone = props.id ? props.tone : 'idle';
  return (
    <article className={`wallet ${tone}`}>
      <div className="wallet-top">
        <h3>{props.title}</h3>
        <span className="badge">{props.state}</span>
      </div>
      <p className="balance">
        {props.balance} <small>TBILL</small>
      </p>
      <p className="meta">
        {props.kind}
        {props.id && (
          <a
            href={`https://stellar.expert/explorer/testnet/${
              props.id.startsWith('C') ? 'contract' : 'account'
            }/${props.id}`}
            target="_blank"
            rel="noreferrer"
          >
            {short(props.id)} ↗
          </a>
        )}
      </p>
    </article>
  );
}

function Action(props: { title: string; text: string; children: React.ReactNode }) {
  return (
    <>
      <h2>{props.title}</h2>
      <p>{props.text}</p>
      <div className="buttons">{props.children}</div>
    </>
  );
}
