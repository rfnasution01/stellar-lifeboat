// Small display helpers shared by the pages.

/** Token amounts on Stellar have 7 decimals. */
export const STROOPS_PER_UNIT = 10_000_000n;

/** Whole tokens to the smallest on-chain unit. */
export const toStroops = (units: bigint) => units * STROOPS_PER_UNIT;

/** `GABC…WXYZ`: the start and end of an address, enough to recognise it. */
export const short = (id: string, edge = 4) => `${id.slice(0, edge)}…${id.slice(-edge)}`;

/** A balance in tokens, grouped for reading. `null` (no trustline) shows as 0. */
export const tokens = (stroops: bigint | null) =>
  (Number(stroops ?? 0n) / Number(STROOPS_PER_UNIT)).toLocaleString('en-US');
