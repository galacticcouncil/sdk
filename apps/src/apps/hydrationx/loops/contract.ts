import { Tx, WalletTx } from '@galacticcouncil/sdk-eez';
import {
  Abi,
  Address,
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  decodeErrorResult,
  decodeEventLog,
  encodeFunctionData,
  formatUnits,
  getAbiItem,
  Hex,
  isAddressEqual,
  parseAbi,
  size,
} from 'viem';

import { hydrationx } from '../networks';
import { Loop, LoopContract, LoopState } from './types';

/** The same on every loop contract. */
export const LOOP_ABI = parseAbi([
  'function owner() view returns (address)',
  'function l1Account() view returns (address)',
  'function close()',
  'function refresh()',
  'error NotOwner()',
]);

const OPEN_ABI = parseAbi([
  'function open(uint256 amount, uint256 loops, uint256 ratioBps, uint256 limit)',
]);

export const openTx = ({ loop, address }: LoopContract, loops: number): Tx => ({
  to: address,
  data: encodeFunctionData({
    abi: OPEN_ABI,
    args: [loop.start, BigInt(loops), loop.ratioBps, loop.limit],
  }),
});

export const closeTx = ({ address }: LoopContract): Tx => ({
  to: address,
  data: encodeFunctionData({ abi: LOOP_ABI, functionName: 'close' }),
});

export const refreshTx = ({ address }: LoopContract): Tx => ({
  to: address,
  data: encodeFunctionData({ abi: LOOP_ABI, functionName: 'refresh' }),
});

/** What a loop will look like, before anything is sent. */
export function planLoop({ start, ratioBps, calls }: Loop, loops: number) {
  // What is supplied: the start, then each round.
  const rounds = [start];
  for (let i = 0; i < loops; i++) {
    rounds.push((rounds[i] * ratioBps) / 10_000n);
  }
  const collateral = rounds.reduce((a, b) => a + b);
  const debt = collateral - start;
  return {
    rounds,
    debt,
    leverage: Number(collateral) / Number(start),
    ltv: Number(debt) / Number(collateral),
    ...calls(loops),
  };
}

/** Whether a read failed because of the contract itself, not because of the RPC. */
const answered = (e: unknown) =>
  e instanceof BaseError &&
  !!e.walk(
    (cause) =>
      cause instanceof ContractFunctionRevertedError ||
      cause instanceof ContractFunctionZeroDataError
  );

const found = new Map<Address, LoopContract>();

/** Reads a loop contract, or nothing when the address is something else. */
export async function loadLoopContract(loops: Loop[], address: Address) {
  const known = found.get(address);
  if (known) return known;
  const l2 = hydrationx.getProvider('l2');
  const read = { address, abi: LOOP_ABI } as const;
  try {
    const [owner, account] = await Promise.all([
      l2.readContract({ ...read, functionName: 'owner' }),
      l2.readContract({ ...read, functionName: 'l1Account' }),
    ]);
    const own = await hydrationx.getProxyAddress('l1', { on: 'l2', address });
    if (!isAddressEqual(account, own)) return undefined;
    for (const loop of loops) {
      const same = await loop.is(address).catch((e) => {
        if (answered(e)) return false;
        throw e;
      });
      if (!same) continue;
      const contract = { loop, address, owner, account };
      found.set(address, contract);
      return contract;
    }
    return undefined;
  } catch (e) {
    if (answered(e)) return undefined;
    throw e;
  }
}

/** The loop contracts among what a wallet has created, newest first. */
export async function findLoopContracts(loops: Loop[], sent: WalletTx[]) {
  const created = sent.flatMap((tx) => tx.created ?? []);
  const all = await Promise.all(
    created.map((address) => loadLoopContract(loops, address))
  );
  return all.filter((c) => c !== undefined);
}

/** The newest position a contract stored. */
async function lastStored({ loop, address }: LoopContract) {
  const l2 = hydrationx.getProvider('l2');
  const { abi } = loop.contract;
  const event = getAbiItem({ abi, name: 'Position' });
  if (event?.type !== 'event') return undefined;
  const head = await l2.getBlockNumber();
  for (let to = head; to > 0n; to -= 90_000n) {
    const logs = await l2.getLogs({
      address,
      event,
      fromBlock: to > 90_000n ? to - 89_999n : 0n,
      toBlock: to,
    });
    const last = logs.at(-1);
    if (last) {
      const { args } = decodeEventLog({ abi, ...last });
      return {
        hash: last.transactionHash,
        position: loop.stored(args as unknown as Record<string, bigint>),
      };
    }
  }
  return undefined;
}

/** The position of a contract, on Ethereum now and as the contract last read it. */
export async function loadLoop(contract: LoopContract): Promise<LoopState> {
  const { loop, account } = contract;
  const [onL1, stored, ready = true] = await Promise.all([
    loop.position(account),
    lastStored(contract),
    loop.setup?.done(account),
  ]);
  return { onL1, onL2: stored?.position, last: stored?.hash, ready };
}

/** Why a loop contract refused, in words. */
export function explainRevert({ contract, errors }: Loop, data: Hex) {
  try {
    const { errorName, args = [] } = decodeErrorResult({
      abi: contract.abi as Abi,
      data,
    });
    if (errors[errorName]) return errors[errorName](...(args as bigint[]));
  } catch {
    // Not one of the contract's own errors.
  }
  return (
    'The call would fail with ' +
    (size(data) ? data.slice(0, 74) : 'no reason') +
    '.'
  );
}

export const NOT_OWNER = () =>
  'Only the wallet that created this contract can do that.';

export const fixed = (value: bigint, decimals: number, digits: number) =>
  Number(formatUnits(value, decimals)).toFixed(digits);
