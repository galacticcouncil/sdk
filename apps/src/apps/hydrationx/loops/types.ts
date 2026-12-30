import { Known, Names, Read, Side, Tx } from '@galacticcouncil/sdk-eez';
import { Abi, Address, Hash, Hex } from 'viem';

export type Position = {
  collateral: bigint;
  debt: bigint;
  /** What both amounts count */
  symbol: '$' | 'USDC';
  decimals: number;
  leverage: number;
  ltv: number;
};

/** One kind of loop. Its card, tab and page are made from this. */
export type Loop = {
  /** In links and in the browser's storage */
  id: string;
  title: string;
  /** Heading of the position */
  market: string;
  /** What it does, under the title of its card */
  about: string;
  /** What runs on each chain */
  runs: Record<Side, string>;
  /** What else there is to know */
  note: string;
  /** The contract on the L2 that each wallet creates */
  contract: Known & { abi: Abi; code: Hex };
  source: string;
  /** Its own names in the source for the contracts it calls */
  fields: Record<string, string>;
  /** The contracts it calls on Ethereum, besides the ones in `known.ts` */
  known: Names;

  asset: string;
  start: bigint;
  decimals: number;
  /** Decimals shown in the plan */
  digits: number;
  /** Share of the previous amount borrowed in each round */
  ratioBps: bigint;
  /** Least health on Aave, highest LTV on Morpho. 18 decimals */
  limit: bigint;
  /** Calls on Ethereum to open it */
  calls: (loops: number) => { writes: number; reads: number };

  deploy: Tx;
  /** Whether a loop contract is of this kind. Can throw when it is not. */
  is: (address: Address) => Promise<boolean>;
  /** A transaction it needs before the first `open` */
  setup?: {
    label: string;
    hint: string;
    data: Hex;
    done: (account: Address) => Promise<boolean>;
  };
  /** The position as the market on Ethereum has it now */
  position: (account: Address) => Promise<Position | undefined>;
  /** The position in the contract's `Position` event */
  stored: (args: Record<string, bigint>) => Position | undefined;
  /** Loan to value at which the market liquidates */
  liquidation: () => Promise<number>;
  /** Why its contract refused, by error */
  errors: Record<string, (...args: readonly bigint[]) => string>;
  /** What a transaction may change */
  reads: (contract: LoopContract) => Read[];
};

/** A loop contract and the account it acts from on Ethereum. */
export type LoopContract = {
  loop: Loop;
  address: Address;
  account: Address;
  owner: Address;
};

export type LoopState = {
  onL1?: Position;
  onL2?: Position;
  /** False before `setup` */
  ready: boolean;
  /** The transaction that stored `onL2` */
  last?: Hash;
};
