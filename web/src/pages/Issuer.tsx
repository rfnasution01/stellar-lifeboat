import { useCallback, useEffect, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import DropZone from '../components/DropZone';
import Icon from '../components/Icon';
import Requirements from '../components/Requirements';
import LoadingBar from '../components/LoadingBar';
import { useSlowTask } from '../lib/slowTask';
import { MIN_PASSPHRASE } from '../lib/backup';
import {
  approve,
  createAsset,
  declareQDay,
  downloadIssuerFile,
  loadRequests,
  parseIssuerFile,
  recentHolders,
  reject,
  send,
  signIn,
  type IssuerFile,
  type IssuerSession,
  type Request,
} from '../lib/issuer';
import { loadConfig } from '../lib/recovery';

type Run = (label: string, action: () => Promise<void>) => Promise<void>;

const short = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;
const units7 = (stroops: bigint | null) => (Number(stroops ?? 0n) / 1e7).toLocaleString('en-US');
const inviteLink = (contract: string) =>
  `${window.location.origin}${window.location.pathname}#/investor?recovery=${contract}`;

const DELAYS = [
  { seconds: 30, label: '30 seconds (testing)' },
  { seconds: 86_400, label: '1 day' },
  { seconds: 604_800, label: '7 days' },
];

export default function Issuer() {
  const [session, setSession] = useState<IssuerSession | null>(null);
  const [tab, setTab] = useState<'create' | 'open'>('create');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run: Run = useCallback(async (label, action) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, []);

  return (
    <main className="wrap narrow">
      {session ? (
        <Dashboard session={session} busy={busy} run={run} onSignOut={() => setSession(null)} />
      ) : (
        <>
          <div className="tabs" role="group" aria-label="Issuer">
            <button aria-pressed={tab === 'create'} onClick={() => setTab('create')} disabled={!!busy}>
              <Icon name="bank" size={28} />
              New asset
            </button>
            <button aria-pressed={tab === 'open'} onClick={() => setTab('open')} disabled={!!busy}>
              <Icon name="key" size={28} />
              My asset
            </button>
          </div>
          {tab === 'create' ? (
            <Create busy={busy} run={run} onDone={setSession} />
          ) : (
            <Open busy={busy} run={run} onDone={setSession} />
          )}
        </>
      )}

      <div aria-live="polite">
        {busy?.trim() && (
          <p className="busy">
            <span className="spinner" /> {busy}…
          </p>
        )}
        {error && (
          <p className="alert bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}

interface EntryProps {
  busy: string | null;
  run: Run;
  onDone: (session: IssuerSession) => void;
}

function Create({ busy, run, onDone }: EntryProps) {
  const [code, setCode] = useState('');
  const [delay, setDelay] = useState(DELAYS[0].seconds);
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [made, setMade] = useState<IssuerFile | null>(null);
  const { phase, track } = useSlowTask();

  const create = () =>
    run(' ', () =>
      track(
        async () => (await createAsset(code.trim(), delay, passphrase, () => undefined)).file,
        (file) => {
          downloadIssuerFile(file);
          setMade(file);
        }
      )
    );

  // The file is the only way back in, so make sure it was really saved.
  const confirm = (picked: File) =>
    run('Checking the file', async () => {
      const file = parseIssuerFile(await picked.text());
      if (file.seed !== made!.seed) {
        throw new Error('Wrong file. Choose the one you just downloaded.');
      }
      onDone(await signIn(file, passphrase));
    });

  if (phase !== 'idle') {
    return (
      <section className="panel center">
        <LoadingBar title={`Creating ${code.trim()}`} finished={phase === 'finished'} />
      </section>
    );
  }

  if (made) {
    return (
      <section className="panel center">
        <span className="success">
          <Icon name="check" size={44} />
        </span>
        <h2>{made.code} is ready</h2>
        <DropZone
          label="Issuer file to confirm"
          text="Drop the key file you just downloaded"
          disabled={!!busy}
          onPick={confirm}
        />
        <button className="link" onClick={() => downloadIssuerFile(made)}>
          Download it again
        </button>
      </section>
    );
  }

  const ready = code.trim() && passphrase.length >= MIN_PASSPHRASE && passphrase === repeat;

  return (
    <section className="panel center">
      <input
        aria-label="Asset code"
        placeholder="Asset code, e.g. TBILL"
        maxLength={12}
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
      />
      <label className="field">
        Waiting period before a recovery
        <select value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
          {DELAYS.map((d) => (
            <option key={d.seconds} value={d.seconds}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <input
        type="password"
        aria-label="Issuer passphrase"
        placeholder={`Passphrase (${MIN_PASSPHRASE}+ characters)`}
        autoComplete="new-password"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
      />
      <input
        type="password"
        aria-label="Repeat issuer passphrase"
        placeholder="Repeat passphrase"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Requirements
        items={[
          { ok: code.trim().length > 0, label: 'Asset code entered' },
          { ok: passphrase.length >= MIN_PASSPHRASE, label: `Passphrase has at least ${MIN_PASSPHRASE} characters` },
          { ok: passphrase.length > 0 && passphrase === repeat, label: 'Both passphrases match' },
        ]}
      />
      <button className="primary" onClick={create} disabled={!!busy || !ready}>
        Create asset
      </button>
      <small>You will download a key file. Lose it and nobody can approve recoveries.</small>
    </section>
  );
}

function Open({ busy, run, onDone }: EntryProps) {
  const [file, setFile] = useState<IssuerFile | null>(null);
  const [passphrase, setPassphrase] = useState('');

  return (
    <section className="panel center">
      <DropZone
        label="Issuer key file"
        text={file ? `${file.code} key file loaded` : 'Drop your issuer key file'}
        disabled={!!busy}
        onPick={(picked) =>
          void run('Reading the file', async () => setFile(parseIssuerFile(await picked.text())))
        }
      />
      {file && (
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            void run('Signing in', async () => onDone(await signIn(file, passphrase)));
          }}
        >
          <input
            type="password"
            aria-label="Issuer passphrase"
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

function Dashboard({
  session,
  busy,
  run,
  onSignOut,
}: {
  session: IssuerSession;
  busy: string | null;
  run: Run;
  onSignOut: () => void;
}) {
  const [config, setConfig] = useState(session.config);
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [lookup, setLookup] = useState('');
  const [to, setTo] = useState('');
  const [units, setUnits] = useState('');
  const [sent, setSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmQDay, setConfirmQDay] = useState(false);

  const load = useCallback(
    async (extra: string[]) => {
      const found = await recentHolders(session.config.contract);
      setRequests(await loadRequests(session, [...new Set([...found, ...extra])]));
    },
    [session]
  );

  useEffect(() => {
    void run('Loading requests', () => load([]));
  }, [load, run]);

  const copy = () =>
    run('Copying', async () => {
      await navigator.clipboard.writeText(inviteLink(config.contract));
      setCopied(true);
    });

  const decide = (label: string, action: () => Promise<unknown>) =>
    run(label, async () => {
      await action();
      await load(added);
    });

  const waiting = requests?.filter((r) => r.status.request) ?? [];
  const protectedCount = requests?.filter((r) => r.status.registered).length ?? 0;

  return (
    <>
      <div className="asset-bar">
        <span className="pill">
          <b>{config.assetCode}</b> {short(config.contract)}
        </span>
        <button className="link" onClick={onSignOut} disabled={!!busy}>
          Sign out
        </button>
      </div>

      <section className="panel center">
        <p>Invite your investors</p>
        <button className="primary" onClick={copy} disabled={!!busy}>
          {copied ? 'Link copied ✓' : 'Copy invite link'}
        </button>
        <code className="address">{inviteLink(config.contract)}</code>
      </section>

      <section className="panel">
        <div className="row">
          <h2>Requests {waiting.length > 0 && <span className="count">{waiting.length}</span>}</h2>
          <button onClick={() => run('Refreshing', () => load(added))} disabled={!!busy}>
            Refresh
          </button>
        </div>
        <small>Protected investors: {protectedCount}</small>

        {requests && waiting.length === 0 && <p>No requests right now.</p>}

        <ul className="requests">
          {waiting.map(({ holder, status }) => {
            const request = status.request!;
            return (
              <li key={holder}>
                <span>
                  <b>
                    <code>{short(holder)}</code> → <code>{short(request.destination)}</code>
                  </b>
                  <small>
                    {units7(status.balance)} {config.assetCode}
                    {request.objected && ' · old wallet objected'}
                  </small>
                </span>
                {request.readyAt === null ? (
                  <span className="buttons">
                    <button
                      onClick={() => decide('Rejecting', () => reject(session, holder))}
                      disabled={!!busy}
                    >
                      Reject
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        decide('Approving', () => approve(session, holder, request.destination))
                      }
                      disabled={!!busy}
                    >
                      Approve
                    </button>
                  </span>
                ) : (
                  <span className="badge ok">Approved</span>
                )}
              </li>
            );
          })}
        </ul>

        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            const holder = lookup.trim();
            void run('Looking up', async () => {
              if (!StrKey.isValidEd25519PublicKey(holder)) {
                throw new Error('That is not a wallet address (G…).');
              }
              const next = [...added, holder];
              await load(next);
              setAdded(next);
              setLookup('');
            });
          }}
        >
          <input
            aria-label="Investor address to look up"
            placeholder="Missing one? Paste the wallet (G…)"
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
          />
          <button disabled={!!busy || !lookup.trim()}>Find</button>
        </form>
      </section>

      <section className="panel">
        <h2>Send {config.assetCode}</h2>
        <form
          className="send"
          onSubmit={(e) => {
            e.preventDefault();
            setSent(false);
            void run('Sending', async () => {
              await send(session, to.trim(), BigInt(units));
              setSent(true);
              await load(added);
            });
          }}
        >
          <input
            aria-label="Recipient wallet"
            placeholder="Investor wallet (G…)"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <input
            aria-label="Amount"
            placeholder="Amount"
            inputMode="numeric"
            value={units}
            onChange={(e) => setUnits(e.target.value.replace(/\D/g, ''))}
          />
          <button className="primary" disabled={!!busy || !to.trim() || !Number(units)}>
            Send
          </button>
        </form>
        {sent && <p className="good">Sent.</p>}
        <small>The investor first opens your invite link and allows {config.assetCode}.</small>
      </section>

      <details className="log">
        <summary>Emergency</summary>
        {config.qday ? (
          <p className="alert bad">Q-Day is on for this asset.</p>
        ) : (
          <div className="alert bad">
            <p>
              Declare Q-Day only if Ed25519 is broken. New backups close, and{' '}
              <b>this cannot be undone</b>.
            </p>
            <button
              disabled={!!busy}
              onClick={() => {
                if (!confirmQDay) return setConfirmQDay(true);
                void run('Declaring Q-Day', async () => {
                  await declareQDay(session);
                  setConfig(await loadConfig(session.relayer, config.contract));
                });
              }}
            >
              {confirmQDay ? 'Click again to confirm' : 'Declare Q-Day'}
            </button>
          </div>
        )}
      </details>
    </>
  );
}
