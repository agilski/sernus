/**
 * Runs a safety sweep until a run finds nothing more, and says how many it handled. One run takes
 * the oldest batch only (`SWEEP_LIMIT`); a local database keeps earlier runs' bookings, which fall
 * due as days pass with no worker sweeping them, so the row a test made can sit past the first batch.
 */
export const drainSweep = async (run: () => Promise<number>, maxRuns = 100): Promise<number> => {
  let total = 0;
  for (let i = 0; i < maxRuns; i += 1) {
    const handled = await run();
    if (handled === 0) return total;
    total += handled;
  }
  throw new Error(`The sweep still found work after ${maxRuns} runs`);
};
