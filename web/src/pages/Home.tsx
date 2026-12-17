import HeroArt from '../components/HeroArt';
import Icon from '../components/Icon';

export default function Home() {
  return (
    <main className="wrap">
      <header className="hero">
        <h1>
          Lost the key? <em>Keep the asset.</em>
        </h1>
        <p>Backup recovery for tokenized assets on Stellar. Quantum-safe.</p>
        <HeroArt />
      </header>

      <section className="choices">
        <article className="choice">
          <span className="choice-icon">
            <Icon name="shield" size={30} />
          </span>
          <h2>I hold an asset</h2>
          <p>Protect or recover it.</p>
          <a className="button primary" href="#/investor">
            Get started →
          </a>
        </article>
        <article className="choice">
          <span className="choice-icon">
            <Icon name="play" size={30} />
          </span>
          <h2>Show me how</h2>
          <p>2 minutes, no wallet.</p>
          <a className="button" href="#/demo">
            Run the demo →
          </a>
        </article>
        <article className="choice">
          <span className="choice-icon">
            <Icon name="bank" size={30} />
          </span>
          <h2>I issue an asset</h2>
          <p>Approve recoveries.</p>
          <a className="button" href="#/issuer">
            Set up →
          </a>
        </article>
      </section>
    </main>
  );
}
