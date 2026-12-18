import { useCallback, useState } from 'react';

export type SlowPhase = 'idle' | 'working' | 'finished';

const HOLD_AT_100_MS = 800;

/**
 * For work with no real progress signal, like creating an asset. The page shows a progress bar
 * while `phase` is not `idle`, and the bar reads 100% only once the work is done.
 */
export function useSlowTask() {
  const [phase, setPhase] = useState<SlowPhase>('idle');

  /** Runs `work`, shows 100% briefly, then calls `apply` with its result. Errors reset the bar. */
  const track = useCallback(async <T,>(work: () => Promise<T>, apply: (result: T) => void) => {
    setPhase('working');
    try {
      const result = await work();
      setPhase('finished');
      await new Promise((resolve) => setTimeout(resolve, HOLD_AT_100_MS));
      // Same tick, so the page never flashes the form between the bar and the result.
      apply(result);
      setPhase('idle');
    } catch (err) {
      setPhase('idle');
      throw err;
    }
  }, []);

  return { phase, track };
}
