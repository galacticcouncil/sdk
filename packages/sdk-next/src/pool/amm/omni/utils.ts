import { HUB_ASSET_ID, SYSTEM_ASSET_ID } from '../../../consts';

import { TEmaPair } from '../../../oracle';

import { TSlipFeeLevels } from './types';

export const getEmaPair = (asset: number): TEmaPair => {
  return asset === SYSTEM_ASSET_ID
    ? [SYSTEM_ASSET_ID, HUB_ASSET_ID]
    : [HUB_ASSET_ID, asset];
};

export const getEmaKey = (asset: number): string => {
  return getEmaPair(asset).join(':');
};

// 464 stores one level for both directions, 465 splits it into in/out
export const toSlipFeeLevels = (value: unknown): TSlipFeeLevels => {
  if (typeof value === 'number') {
    return { levelIn: value, levelOut: value };
  }
  const { level_in, level_out } = value as {
    level_in: number;
    level_out: number;
  };
  return { levelIn: level_in, levelOut: level_out };
};

export const getSlipFeeLevels = (
  assetIn: number,
  assetOut: number,
  levels: (asset: number) => TSlipFeeLevels | undefined
): { assetInSlipFeeLevel?: number; assetOutSlipFeeLevel?: number } => ({
  assetInSlipFeeLevel: levels(assetIn)?.levelIn,
  assetOutSlipFeeLevel: levels(assetOut)?.levelOut,
});
