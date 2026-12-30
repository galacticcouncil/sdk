import type { Abi, Address, Hex } from 'viem';

export type Unit = [symbol: string, decimals: number, shown: number];

/** What is known of a contract or an account. Every part but the name can be left out. */
export type Known = {
  name: string;
  /** Unset for a contract that wallets create, which its code tells */
  at?: Address;
  abi?: Abi;
  /** What its numbers count, by parameter or by `function.parameter` */
  units?: Record<string, Unit | 'token'>;
  /** Creation code, without the constructor's arguments */
  code?: Hex;
};

/** What the decoder can name. An address can have several rows. */
export type Names = Known[];

/** 32 bytes of calldata and what they mean. The first one of a call is its 4-byte selector. */
export type Word = { hex: Hex; name: string; type: string; text: string };

export type Decoded = {
  /** `Aave.supply`, `Aave.0x617ba037` for an unknown function, or only the contract without calldata */
  name: string;
  args: [name: string, text: string][];
  words: Word[];
};
