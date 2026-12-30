import { type Address, formatUnits, isAddressEqual } from 'viem';

import { PROXY_ABI } from '../protocol/abi';
import type { EezNetwork } from '../types';
import { short } from '../utils';
import type { Known, Names, Unit } from './types';

/** The names every network has: its EEZ contracts, and the wallet. */
export const namesFor = ({ chains }: EezNetwork, wallet?: Address): Names => [
  ...chains.map(({ rollupId, manager }) => ({
    name: rollupId ? 'EEZL2' : 'EEZ',
    at: manager,
    abi: PROXY_ABI,
  })),
  ...(wallet ? [{ name: 'wallet', at: wallet }] : []),
];

/** All rows of an address as one. The first one names it. */
export function knownAt(names: Names, address: Address) {
  const rows = names.filter(({ at }) => at && isAddressEqual(at, address));
  const units: NonNullable<Known['units']> = {};
  for (const row of rows) Object.assign(units, row.units);
  return {
    name: rows[0]?.name ?? short(address),
    abi: rows.flatMap((row) => row.abi ?? []),
    units,
  };
}

export const nameOf = (names: Names, address: Address) =>
  knownAt(names, address).name;

/** `1,400 USDC` */
export function amount(value: bigint, [symbol, decimals, shown]: Unit) {
  const text = Number(formatUnits(value, decimals)).toLocaleString('en-US', {
    maximumFractionDigits: shown,
  });
  if (symbol === '$' || symbol === '%')
    return symbol === '$' ? '$' + text : text + '%';
  return symbol ? `${text} ${symbol}` : text;
}
