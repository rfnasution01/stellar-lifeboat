import { useCallback, useEffect, useState } from 'react';
import DropZone from '../components/DropZone';
import Icon from '../components/Icon';
import QuantumWalletPanel from '../components/QuantumWalletPanel';
import QuantumWalletSetup from '../components/QuantumWalletSetup';
import Requirements from '../components/Requirements';
import LoadingBar from '../components/LoadingBar';
import { useSlowTask } from '../lib/slowTask';
import {
  createBackup,
  downloadBackup,
  openBackup,
  parseBackup,
  MIN_PASSPHRASE,
  type BackupFile,
} from '../lib/backup';
import {
  addTrustline,
  balanceOrNull,
  executeRecovery,
  holderStatus,
  loadConfig,
  objectToRequest,
  register,
  requestRecovery,
  type HolderStatus,
  type RecoveryConfig,
} from '../lib/recovery';
import type { PqKey } from '../lib/pq';
import { approveAsTestIssuer, createTestAsset, isTestIssuer } from '../lib/testAsset';
import { WalletSetupNeeded, type Wallet } from '../lib/wallet';

/** Runs one action at a time and keeps the message of whatever failed. */
type Run = (label: string, action: () => Promise<void>) => Promise<void>;

const short = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;
const amount = (stroops: bigint | null, code: string) =>
  `${(Number(stroops ?? 0n) / 1e7).toLocaleString('en-US')} ${code}`;

interface Props {
  invite: string | null;
  wallet: Wallet | null;
  onConnect: () => void;
  onWalletProblem: (reason: WalletSetupNeeded['reason']) => void;
}

export default function Investor({ invite, wallet, onConnect, onWalletProblem }: Props) {
  const [contract, setContract] = useState(invite ?? '');
  const [config, setConfig] = useState<RecoveryConfig | null>(null);
  const [tab, setTab] = useState<'protect' | 'recover' | 'wallet'>('protect');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { phase, track } = useSlowTask();

  const run: Run = useCallback(
    async (label, action) => {
      setBusy(label);
      setError(null);
      try {
        await action();
      } catch (err) {
        if (err instanceof WalletSetupNeeded) onWalletProblem(err.reason);
        else setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [onWalletProblem]
  );

  const open = useCallback(
    (source: Wallet, id: string) =>
      run('Opening', async () => {
        setConfig(null);
        setContract(id);
        setConfig(await loadConfig(source.source, id.trim()));
      }),
    [run]
  );

  // An invite link opens its asset as soon as a wallet is connected.
  useEffect(() => {
    if (wallet && invite) void open(wallet, invite);
  }, [wallet, invite, open]);

  /** Settings can change while the page is open, for instance when the issuer declares Q-Day. */
  const refreshConfig = useCallback(async () => {
    if (!wallet || !config) return;
    const next = await loadConfig(wallet.source, config.contract);
    setConfig((previous) => (previous && previous.qday === next.qday ? previous : next));
  }, [wallet, config]);

  const testAsset = () =>
    run(' ', () =>
      track(
        async () => {
          const id = await createTestAsset(wallet!, () => undefined);
          return { id, config: await loadConfig(wallet!.source, id) };
        },
        (made) => {
          setContract(made.id);
          setConfig(made.config);
        }
      )
    );

  if (!wallet) {
    return (
      <main className="wrap narrow">
        <section className="panel center">
          <span className="choice-icon">
            <Icon name="wallet" size={34} />
          </span>
          <h1>Connect your wallet</h1>
          <button className="primary" onClick={onConnect}>
            Connect wallet
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="wrap narrow">
      {!config && phase !== 'idle' ? (
        <section className="panel center">
          <LoadingBar title="Creating a test asset" finished={phase === 'finished'} />
        </section>
      ) : !config ? (
        <section className="panel center">
          <span className="choice-icon">
            <Icon name="bank" size={34} />
          </span>
          <h1>Which asset?</h1>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              void open(wallet, contract);
            }}
          >
            <input
              aria-label="Recovery ID"
              placeholder="Recovery ID from your issuer (C…)"
              value={contract}
              onChange={(e) => setContract(e.target.value)}
            />
            <button className="primary" disabled={!!busy || !contract.trim()}>
              Open
            </button>
          </form>
          <span className="divider">or</span>
          <button onClick={testAsset} disabled={!!busy}>
            Use a test asset
          </button>
        </section>
      ) : (
        <>
          <div className="asset-bar">
            <span className="pill">
              <b>{config.assetCode}</b> {short(config.contract)}
            </span>
            <button className="link" onClick={() => setConfig(null)} disabled={!!busy}>
              Change
            </button>
          </div>

          {config.qday && (
            <p className="alert bad">Q-Day is on. New backups are closed for this asset.</p>
          )}

          <div className="tabs three" role="group" aria-label="What do you want to do?">
            <button aria-pressed={tab === 'protect'} onClick={() => setTab('protect')}>
              <Icon name="shield" size={28} />
              Protect
            </button>
            <button aria-pressed={tab === 'recover'} onClick={() => setTab('recover')}>
              <Icon name="restore" size={28} />
              Recover
            </button>
            <button aria-pressed={tab === 'wallet'} onClick={() => setTab('wallet')}>
              <Icon name="key" size={28} />
              Quantum wallet
            </button>
          </div>

          {tab === 'wallet' ? (
            <QuantumWalletPanel
              key={wallet.address + config.contract}
              wallet={wallet}
              config={config}
              busy={busy}
              run={run}
            />
          ) : tab === 'protect' ? (
            <Protect
              key={wallet.address + config.contract}
              wallet={wallet}
              config={config}
              busy={busy}
              run={run}
              onRefreshConfig={refreshConfig}
            />
          ) : (
            <Recover
              key={wallet.address + config.contract}
              wallet={wallet}
              config={config}
              busy={busy}
              run={run}
              onRefreshConfig={refreshConfig}
              onConnect={onConnect}
              onContract={(id) => void open(wallet, id)}
            />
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

interface FlowProps {
  wallet: Wallet;
  config: RecoveryConfig;
  busy: string | null;
  run: Run;
  onRefreshConfig: () => Promise<void>;
}

/** Numbered dots, so the user sees how far there is to go. */
function Progress({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="dots">
      {steps.map((label, i) => (
        <li key={label} className={i < current ? 'done' : i === current ? 'active' : ''}>
          <span>{i < current ? <Icon name="check" size={16} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

function Protect({ wallet, config, busy, run, onRefreshConfig }: FlowProps) {
  const [status, setStatus] = useState<HolderStatus | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [created, setCreated] = useState<{ file: BackupFile; key: PqKey } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [fetching, setFetching] = useState(false);

  const refresh = useCallback(
    async () => setStatus(await holderStatus(wallet.source, config, wallet.address)),
    [wallet, config]
  );
  useEffect(() => {
    void run(' ', refresh);
  }, [refresh, run]);

  // First load: nothing to show yet.
  if (!status) {
    return (
      <section className="panel center" aria-busy="true" aria-label="Loading">
        <span className="skeleton amount" />
        <span className="skeleton label" />
        <span className="skeleton row" />
      </section>
    );
  }

  /** Reload after the user asks: the figures turn into skeletons until the new ones arrive. */
  const reload = () =>
    run(' ', async () => {
      setFetching(true);
      try {
        await Promise.all([refresh(), onRefreshConfig()]);
      } finally {
        setFetching(false);
      }
    });

  const create = () =>
    run('Creating your backup', async () => {
      const backup = await createBackup(config.contract, wallet.address, passphrase);
      downloadBackup(backup.file);
      setCreated(backup);
      setConfirmed(false);
    });

  // Registration cannot be replaced, so prove the saved file opens before using it.
  const confirm = (file: File) =>
    run('Checking the file', async () => {
      const key = await openBackup(parseBackup(await file.text()), passphrase);
      if (key.publicKey.join() !== created!.key.publicKey.join()) {
        throw new Error('Wrong file. Choose the one you just downloaded.');
      }
      setConfirmed(true);
    });

  const protect = () =>
    run('Protecting your wallet', async () => {
      await register(wallet.source, config, wallet.address, created!.key);
      await refresh();
    });

  const object = () =>
    run('Objecting', async () => {
      await objectToRequest(wallet.source, config, wallet.address);
      await refresh();
    });

  const startOver = () => {
    setCreated(null);
    setConfirmed(false);
  };

  const ready = passphrase.length >= MIN_PASSPHRASE && passphrase === repeat;
  const step = confirmed ? 2 : created ? 1 : 0;

  return (
    <section className="panel center" aria-busy={fetching}>
      {fetching ? (
        <>
          <span className="skeleton amount" />
          <span className="skeleton label" />
        </>
      ) : (
        <>
          <span className="big">{amount(status.balance, config.assetCode)}</span>
          <span
            className={`badge ${status.frozen ? 'bad' : status.registered ? 'ok' : 'warn'}`}
          >
            {status.frozen ? 'Frozen' : status.registered ? 'Protected' : 'Not protected'}
          </span>
        </>
      )}
      <button className="refresh" onClick={reload} disabled={!!busy}>
        <span className={fetching ? 'spinning' : ''}>
          <Icon name="refresh" size={16} />
        </span>
        {fetching ? 'Refreshing…' : 'Refresh'}
      </button>

      {status.request && (
        <div className="alert bad">
          <p>
            Someone wants to move this to <code>{short(status.request.destination)}</code>
          </p>
          <button onClick={object} disabled={!!busy || status.request.objected || config.qday}>
            {status.request.objected ? 'Objection sent' : 'Not me'}
          </button>
        </div>
      )}

      {status.balance === null && (
        <button
          className="primary"
          disabled={!!busy}
          onClick={() =>
            run('Preparing your wallet', async () => {
              await addTrustline(wallet.source, config);
              await refresh();
            })
          }
        >
          Allow this wallet to receive {config.assetCode}
        </button>
      )}

      {status.registered ? (
        <>
          <span className="success">
            <Icon name="shield" size={44} />
          </span>
          <p>Keep your backup file and passphrase safe. You need both.</p>
        </>
      ) : (
        !config.qday && (
          <>
            <Progress steps={['Passphrase', 'Check file', 'Protect']} current={step} />

            {step === 0 && (
              <>
                <input
                  type="password"
                  aria-label="Passphrase"
                  placeholder={`Passphrase (${MIN_PASSPHRASE}+ characters)`}
                  autoComplete="new-password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
                <input
                  type="password"
                  aria-label="Repeat passphrase"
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
                  Download backup
                </button>
                <small>Forgotten passphrases can’t be reset.</small>
              </>
            )}

            {step === 1 && (
              <>
                <DropZone
                  label="Backup file to confirm"
                  text="Drop the file you just downloaded"
                  disabled={!!busy}
                  onPick={confirm}
                />
                <button className="link" onClick={startOver}>
                  Start over
                </button>
              </>
            )}

            {step === 2 && (
              <>
                <button className="primary" onClick={protect} disabled={!!busy}>
                  Protect my wallet
                </button>
                <small>This backup can’t be changed later.</small>
              </>
            )}
          </>
        )
      )}
    </section>
  );
}

function Recover({
  wallet,
  config,
  busy,
  run,
  onRefreshConfig,
  onConnect,
  onContract,
}: FlowProps & { onConnect: () => void; onContract: (id: string) => void }) {
  const [file, setFile] = useState<BackupFile | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [status, setStatus] = useState<HolderStatus | null>(null);
  /** `null` while this wallet has no trustline for the asset. */
  const [mine, setMine] = useState<bigint | null>(null);
  const [recovered, setRecovered] = useState(false);
  /** After Q-Day: the quantum-safe wallet created in this session. */
  const [quantumAddress, setQuantumAddress] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  /** Where the recovered assets go: a quantum-safe contract after Q-Day, otherwise this wallet. */
  const receiverOf = useCallback(
    (next: HolderStatus | null) => {
      if (!config.qday) return wallet.address;
      if (quantumAddress) return quantumAddress;
      const requested = next?.request?.destination;
      return requested?.startsWith('C') ? requested : null;
    },
    [config.qday, quantumAddress, wallet.address]
  );

  const refresh = useCallback(
    async (holder: string) => {
      const next = await holderStatus(wallet.source, config, holder);
      setStatus(next);
      const receiver = receiverOf(next);
      setMine(receiver ? await balanceOrNull(wallet.source, config, receiver) : null);
    },
    [wallet, config, receiverOf]
  );

  const pick = (picked: File) =>
    run('Reading the file', async () => {
      const backup = parseBackup(await picked.text());
      if (backup.contract !== config.contract) {
        setFile(null);
        onContract(backup.contract);
        throw new Error('That file is for another asset. It is open now: drop it again.');
      }
      setRecovered(false);
      setFile(backup);
      await refresh(backup.holder);
    });

  const trust = () =>
    run('Preparing your wallet', async () => {
      await addTrustline(wallet.source, config);
      await refresh(file!.holder);
    });

  const request = () =>
    run('Sending your request', async () => {
      const key = await openBackup(file!, passphrase);
      await requestRecovery(wallet.source, config, file!.holder, receiverOf(status)!, key);
      await refresh(file!.holder);
    });

  const approve = () =>
    run('Approving', async () => {
      await approveAsTestIssuer(config, file!.holder, status!.request!.destination);
      await refresh(file!.holder);
    });

  const execute = () =>
    run('Moving your balance', async () => {
      await executeRecovery(wallet.source, config, file!.holder);
      // Read the new balance first, so "done" never appears with a stale amount.
      const holder = await holderStatus(wallet.source, config, file!.holder);
      const receiver = receiverOf(holder);
      const received = receiver ? await balanceOrNull(wallet.source, config, receiver) : null;
      setStatus(holder);
      setMine(received);
      setRecovered(true);
    });

  if (!file || !status) {
    return (
      <section className="panel center">
        <DropZone label="Backup file" text="Drop your backup file" disabled={!!busy} onPick={pick} />
      </section>
    );
  }

  /** Reload after the user asks: the figures turn into skeletons until the new ones arrive. */
  const reload = () =>
    run(' ', async () => {
      setFetching(true);
      try {
        await Promise.all([refresh(file.holder), onRefreshConfig()]);
      } finally {
        setFetching(false);
      }
    });

  const pending = status.request;
  const receiver = receiverOf(status);
  const mineRequested = receiver !== null && pending?.destination === receiver;
  // A few extra seconds because ledger time trails the browser clock.
  const wait = pending?.readyAt ? Math.ceil(pending.readyAt + 8 - now / 1000) : 0;
  const step = recovered ? 3 : mineRequested ? (pending!.readyAt === null ? 1 : 2) : 0;

  return (
    <section className="panel center" aria-busy={fetching}>
      {fetching ? (
        <>
          <span className="skeleton amount" />
          <span className="skeleton label" />
        </>
      ) : (
        <>
          <span className="big">
            {recovered
              ? amount(mine ?? 0n, config.assetCode)
              : amount(status.balance, config.assetCode)}
          </span>
          <span className="pill">
            {short(file.holder)} → {config.qday && !receiver ? 'quantum wallet' : short(receiver ?? wallet.address)}
          </span>
        </>
      )}
      <button className="refresh" onClick={reload} disabled={!!busy}>
        <span className={fetching ? 'spinning' : ''}>
          <Icon name="refresh" size={16} />
        </span>
        {fetching ? 'Refreshing…' : 'Refresh'}
      </button>

      {!recovered && !config.qday && file.holder === wallet.address ? (
        <>
          <p>Connect your new wallet.</p>
          <button className="primary" onClick={onConnect}>
            Switch wallet
          </button>
        </>
      ) : !recovered && !status.registered ? (
        <p className="alert warn">No backup is registered for that wallet.</p>
      ) : !recovered && !config.qday && mine === null ? (
        <button className="primary" onClick={trust} disabled={!!busy}>
          Allow this wallet to receive {config.assetCode}
        </button>
      ) : !recovered && config.qday && !receiver ? (
        <QuantumWalletSetup
          feePayer={wallet.source}
          busy={busy}
          run={run}
          onReady={(address) => {
            setQuantumAddress(address);
            void run(' ', () => refresh(file.holder));
          }}
        />
      ) : (
        <>
          <Progress steps={['Request', 'Approval', 'Receive']} current={step} />

          {step === 0 && (
            <>
              <input
                type="password"
                aria-label="Backup passphrase"
                placeholder="Backup passphrase"
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
              <button className="primary" onClick={request} disabled={!!busy || !passphrase}>
                Request recovery
              </button>
            </>
          )}

          {step === 1 && (
            <>
              <p>
                {pending!.objected
                  ? 'The old wallet objected. The issuer will decide.'
                  : 'Waiting for your issuer.'}
              </p>
              <div className="buttons">
                <button
                  onClick={reload}
                  disabled={!!busy}
                >
                  Check again
                </button>
                {isTestIssuer(config.contract) && (
                  <button className="primary" onClick={approve} disabled={!!busy}>
                    Approve as test issuer
                  </button>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <button className="primary" onClick={execute} disabled={!!busy || wait > 0}>
              {wait > 0 ? `Ready in ${wait}s` : 'Receive my assets'}
            </button>
          )}

          {step === 3 && (
            <>
              <span className="success">
                <Icon name="check" size={44} />
              </span>
              <p>
                {config.qday
                  ? 'Recovered into your quantum-safe wallet. Open the Quantum wallet tab to use it.'
                  : 'Recovered. Now protect this new wallet.'}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
