import type { EezNetwork } from './types';

export function chainOf({ chains }: EezNetwork, key: string) {
  const chain = chains.find((c) => c.key === key);
  if (!chain) throw new Error(`The network has no chain "${key}".`);
  return chain;
}

/** `0x4Cb384…c1A626` */
export const short = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;
