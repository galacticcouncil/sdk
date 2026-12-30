import { hydrationxSepolia } from './hydrationx-sepolia';
import { sepolia } from './sepolia';
import type { RollupConfig } from './types';

export const rollups: RollupConfig[] = [hydrationxSepolia];

export { hydrationxSepolia, sepolia };
export * from './types';
