import { Suspense, lazy, useEffect, useState } from "react";
import ConnectDialog from "./components/ConnectDialog";
import WalletHelp from "./components/WalletHelp";
import Home from "./pages/Home";
import { short } from "./lib/format";
import {
  connectFreighter,
  temporaryWallet,
  WalletSetupNeeded,
  type Wallet,
} from "./lib/wallet";

// The heavy pages (Stellar SDK, post-quantum crypto) load only when opened.
const Demo = lazy(() => import("./pages/Demo"));
const Investor = lazy(() => import("./pages/Investor"));
const Issuer = lazy(() => import("./pages/Issuer"));

const REPO = "https://github.com/rfnasution01/stellar-lifeboat";

/** Hash routes, so a static host needs no rewrite rules. */
function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  return { path: path || "/", query: new URLSearchParams(query) };
}

const LINKS = [
  { path: "/investor", label: "My assets" },
  { path: "/issuer", label: "Issuer" },
  { path: "/demo", label: "How it works" },
];

export default function App() {
  const { path, query } = useRoute();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [picking, setPicking] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState<WalletSetupNeeded["reason"] | null>(null);

  const openPicker = () => {
    setError(null);
    setPicking(true);
  };

  async function connect(make: () => Promise<Wallet>) {
    setConnecting(true);
    setError(null);
    try {
      setWallet(await make());
      setPicking(false);
    } catch (err) {
      if (err instanceof WalletSetupNeeded) {
        setPicking(false);
        setHelp(err.reason);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setConnecting(false);
    }
  }

  return (
    <>
      <header className="nav">
        <div className="nav-inner">
          <a href="#/" className="logo">
            <img src="/logo-light.svg" alt="Lifeboat" width="105" height="48" />
          </a>
          <nav aria-label="Main">
            {LINKS.map((link) => (
              <a
                key={link.path}
                href={`#${link.path}`}
                aria-current={path === link.path || undefined}
              >
                {link.label}
              </a>
            ))}
            <a href={REPO} target="_blank" rel="noreferrer">
              Docs
            </a>
          </nav>
          <span className="chip">Testnet</span>
          <button className="connect" onClick={openPicker}>
            {wallet ? short(wallet.address) : "Connect wallet"}
          </button>
        </div>
      </header>

      <Suspense fallback={<main className="page" aria-busy="true" />}>
        {path === "/investor" ? (
          <Investor
            invite={query.get("recovery")}
            wallet={wallet}
            onConnect={openPicker}
            onWalletProblem={setHelp}
          />
        ) : path === "/issuer" ? (
          <Issuer />
        ) : path === "/demo" ? (
          <Demo />
        ) : (
          <Home />
        )}
      </Suspense>

      <footer className="site-footer">
        Testnet only and unaudited. Not for real assets.
      </footer>

      {picking && (
        <ConnectDialog
          wallet={wallet}
          busy={connecting}
          error={error}
          onPick={(make) => void connect(make)}
          onDisconnect={() => {
            setWallet(null);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {help && (
        <WalletHelp
          reason={help}
          onClose={() => setHelp(null)}
          onReady={() => {
            setHelp(null);
            // Already connected: the failed action can simply be pressed again.
            if (!wallet) void connect(connectFreighter);
          }}
          onTemporary={() => {
            setHelp(null);
            void connect(() => temporaryWallet());
          }}
        />
      )}
    </>
  );
}
