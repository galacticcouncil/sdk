import type { Hex } from 'viem';

import { decodeError } from '../decode/decode';

/** The Composer ran the call to estimate it, and it reverted. */
export class RevertedError extends Error {
  /** Revert data */
  readonly data: Hex;

  constructor(data: Hex) {
    super(decodeError(data));
    this.name = 'RevertedError';
    this.data = data;
  }
}
