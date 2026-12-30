import { aave } from './aave';
import { prime } from './prime';
import { Loop } from './types';

/** Every loop has a card on the console, a tab and a page. */
export const LOOPS: Loop[] = [aave, prime];

export * from './contract';
export * from './types';
