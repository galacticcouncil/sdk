import {
  callTx,
  createProxyTx,
  exceedsEscrow,
  Side,
  Target,
  Tx,
  WalletState,
} from '@galacticcouncil/sdk-eez';
import {
  AbiFunction,
  AbiParameter,
  Address,
  encodeFunctionData,
  formatEther,
  Hex,
  isAddress,
  isAddressEqual,
  isHex,
  parseAbiItem,
  parseUnits,
} from 'viem';

import { FAUCET, USDC } from './known';
import { LoopContract } from './loops';
import { hydrationx, NAME } from './networks';

/** A call to an address of the other chain, as the fields say it. */
export type Call = {
  address: Address;
  data?: Hex;
  value?: bigint;
  /** The function that was typed, to decode the call with */
  fn?: string;
};

/** Text of the fields. */
type Fields = {
  address: string;
  /** `mint(address,address,uint256)`, or calldata */
  fn: string;
  values: string;
  eth: string;
};

export function ethOf(text: string) {
  if (!/^\d+(\.\d{1,18})?$/.test(text.trim()))
    throw new Error('ETH: not a number with up to 18 decimals');
  return parseUnits(text.trim(), 18);
}

export function functionOf(fn: string): AbiFunction {
  try {
    const text = 'function ' + fn.trim().replace(/^function\s+/, '');
    return parseAbiItem(text) as AbiFunction;
  } catch {
    throw new Error(
      'Function: write it as name(type, type), or paste calldata as 0x…'
    );
  }
}

/** `0xC9…2D, [1, 2], "text"`. Numbers and hex stay text, as JSON would round a uint256. */
function valuesOf(text: string): unknown[] {
  const quoted = text.replace(
    /"(?:[^"\\]|\\.)*"|0x[\da-f]*|-?\d+/gi,
    (part) => {
      if (part[0] === '"') return part;
      // viem would add the missing half of a byte.
      if (part.startsWith('0x') && part.length % 2)
        throw new Error(`Values: ${part} is not whole bytes`);
      return `"${part}"`;
    }
  );
  try {
    return JSON.parse(`[${quoted}]`);
  } catch {
    throw new Error(
      'Values: separate them with commas, write a list or a tuple as [1, 2] and text in "quotes"'
    );
  }
}

/**
 * Throws when a value does not have the shape of its type. viem encodes some
 * of those as something else: an empty number as 0, or a tuple with parts left out.
 */
function checkValue(input: AbiParameter, value: unknown, name?: string) {
  const { type } = input;
  const label = name ?? (input.name || type);
  const wrong = (text: string) => new Error(`Values: ${label} ${text}`);
  const list = /^(.*)\[(\d*)\]$/.exec(type);
  if (list) {
    if (!Array.isArray(value) || (list[2] && value.length !== Number(list[2])))
      throw wrong(
        `is a list${list[2] && ` of ${list[2]}`}, write it as [1, 2]`
      );
    for (const item of value)
      checkValue({ ...input, type: list[1] }, item, label);
  } else if ('components' in input) {
    const parts = input.components;
    if (!Array.isArray(value) || value.length !== parts.length)
      throw wrong(`takes ${parts.length} values in brackets, as [1, 2]`);
    parts.forEach((part, i) => checkValue(part, value[i]));
  } else if (type !== 'bool' && typeof value !== 'string') {
    throw wrong('is one value, not a list');
  } else if (value === '' && type !== 'string') {
    throw wrong('is empty');
  } else if (
    type.startsWith('bytes') &&
    !/^0x([\da-f]{2})*$/i.test(value as string)
  ) {
    throw wrong('is not whole bytes in hex, as 0x12ab');
  } else if (
    /^u?int/.test(type) &&
    !/^(-?\d+|0x[\da-f]+)$/i.test(value as string)
  ) {
    throw wrong('is not a whole number');
  }
}

/** What the fields of the custom call say. Throws what is wrong with them. */
export function callOf({ address, fn, values, eth }: Fields): Call {
  const at = address.trim();
  if (!isAddress(at)) throw new Error('Contract: not an address');
  const value = eth.trim() ? ethOf(eth) : undefined;
  const text = fn.trim();
  if (!text || text === '0x') {
    if (!value) throw new Error('Function or calldata: empty, and no ETH');
    return { address: at, value };
  }
  if (text.startsWith('0x')) {
    if (!isHex(text) || text.length % 2)
      throw new Error('Calldata: not whole bytes in hex');
    return { address: at, data: text, value };
  }
  const item = functionOf(text);
  const args = valuesOf(values);
  if (args.length !== item.inputs.length)
    throw new Error(
      `Values: ${item.name} takes ${item.inputs.length}, not ${args.length}`
    );
  item.inputs.forEach((input, i) => checkValue(input, args[i]));
  const data = encodeFunctionData({ abi: [item], args });
  return { address: at, data, value, fn: text };
}

/** Why it cannot be sent now. */
export function blocked(
  state: WalletState,
  { from, to, contract, precompile, created, misplaced }: Target<Side>,
  { data, value = 0n }: Call
) {
  if (misplaced)
    return `This contract is on ${NAME[from]}, not on ${NAME[to]}. Change the direction.`;
  if (data && !contract)
    return `No contract at this address on ${NAME[to]}. The call would do nothing, and ETH sent with it would stay there.`;
  if (precompile && value) return 'This is a precompile. It takes no ETH.';
  if (created && exceedsEscrow(state, from, value))
    return `HydrationX holds ${formatEther(state.held)} ETH on L1, this needs ${formatEther(value)}.`;
  return undefined;
}

/** What the button of a row sends: first the address that stands for the target, once. */
export const nextTx = (target: Target, { data, value }: Call): Tx =>
  target.created
    ? callTx(target, { ...(data && { data }), ...(value && { value }) })
    : createProxyTx(hydrationx.network, target);

/** ETH that the wallet does not get back by itself. */
export const givesAway = (wallet: Address, target: Target, { value }: Tx) =>
  !!value && target.keyed && !isAddressEqual(target.address, wallet);

export type Example = Fields & { name: string; from: Side };

/** Calls that anyone can try. */
export const examples = (
  wallet: Address,
  contracts: LoopContract[]
): Example[] => [
  {
    name: 'Mint 1 test USDC on Ethereum',
    from: 'l2',
    address: FAUCET,
    fn: 'mint(address token, address to, uint256 amount) returns (uint256)',
    values: `${USDC}, ${wallet}, 1000000`,
    eth: '',
  },
  ...contracts.slice(0, 1).map(({ address }) => ({
    name: 'Ask your loop contract who owns it',
    from: 'l1' as const,
    address,
    fn: 'owner() returns (address)',
    values: '',
    eth: '',
  })),
];
