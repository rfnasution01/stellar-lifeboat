import { useEffect, useState } from 'react';

/** Time to reach 99%. If the work takes longer, the bar waits there. */
const SLOW_AFTER_MS = 60_000;

interface Props {
  title: string;
  /** True once the work is done: the bar jumps to 100%. */
  finished: boolean;
}

export default function LoadingBar({ title, finished }: Props) {
  const [percent, setPercent] = useState(1);

  useEffect(() => {
    if (finished) {
      setPercent(100);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.min(1, (Date.now() - started) / SLOW_AFTER_MS);
      setPercent(1 + elapsed * 98);
    }, 200);
    return () => window.clearInterval(timer);
  }, [finished]);

  const shown = Math.floor(percent);

  return (
    <div className="loading" role="progressbar" aria-label={title} aria-valuenow={shown} aria-valuemin={1} aria-valuemax={100}>
      <span className="loading-title">{title}</span>
      <span className="loading-percent">{shown}%</span>
      <span className="loading-track">
        <span className="loading-fill" style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}
