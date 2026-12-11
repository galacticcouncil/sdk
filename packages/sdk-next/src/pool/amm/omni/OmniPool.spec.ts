import { fmt } from '../../../utils';

import { OmniPool, OmniPoolFees } from './OmniPool';

const { FeeUtils } = fmt;

import { omniPool } from '../../../../test/data';

describe('Omnipool', () => {
  it('Should return valid reverse spot pairs for ksm (12 decimals) & hollar (18 decimals)', async () => {
    const pool = OmniPool.fromPool(omniPool);

    const ksmToHollar = pool.parsePair(1000771, 222);
    const ksmToHollarSell = pool.spotPriceOutGivenIn(ksmToHollar);
    const ksmToHollarBuy = pool.spotPriceInGivenOut(ksmToHollar);

    const hollarToKsm = pool.parsePair(222, 1000771);
    const hollarToKsmSell = pool.spotPriceOutGivenIn(hollarToKsm);
    const hollarToKsmBuy = pool.spotPriceInGivenOut(hollarToKsm);

    expect(ksmToHollarSell).toStrictEqual(hollarToKsmBuy);
    expect(ksmToHollarBuy).toStrictEqual(hollarToKsmSell);
  });

  it('Should return valid reverse spot pairs for geth & hollar (both 18 decimals)', async () => {
    const pool = OmniPool.fromPool(omniPool);

    const gethToHollar = pool.parsePair(420, 222);
    const gethToHollarSell = pool.spotPriceOutGivenIn(gethToHollar);
    const gethToHollarBuy = pool.spotPriceInGivenOut(gethToHollar);

    const hollarToGeth = pool.parsePair(222, 420);
    const hollarToGethSell = pool.spotPriceOutGivenIn(hollarToGeth);
    const hollarToGethBuy = pool.spotPriceInGivenOut(hollarToGeth);

    expect(gethToHollarSell).toStrictEqual(hollarToGethBuy);
    expect(gethToHollarBuy).toStrictEqual(hollarToGethSell);
  });

  it('Should return valid reverse spot pairs for ksm & hdx (both 12 decimals)', async () => {
    const pool = OmniPool.fromPool(omniPool);

    const ksmToHdx = pool.parsePair(1000771, 0);
    const ksmToHdxSell = pool.spotPriceOutGivenIn(ksmToHdx);
    const ksmToHdxBuy = pool.spotPriceInGivenOut(ksmToHdx);

    const hdxToKsm = pool.parsePair(0, 1000771);
    const hdxToKsmSell = pool.spotPriceOutGivenIn(hdxToKsm);
    const hdxToKsmBuy = pool.spotPriceInGivenOut(hdxToKsm);

    expect(ksmToHdxSell).toStrictEqual(hdxToKsmBuy);
    expect(ksmToHdxBuy).toStrictEqual(hdxToKsmSell);
  });
});

describe('Omnipool slip fee levels', () => {
  const pool = OmniPool.fromPool(omniPool);
  const fees = (levels: Partial<OmniPoolFees> = {}): OmniPoolFees => ({
    assetFee: FeeUtils.fromPermill(2500),
    protocolFee: FeeUtils.fromPermill(500),
    maxSlipFee: FeeUtils.fromPermill(250000),
    ...levels,
  });
  const hdxToDot = pool.parsePair(0, 5);
  const lrnaToDot = pool.parsePair(1, 5);
  const amountIn = 1_000_000n * 10n ** 12n;
  const amountOut = 1_000n * 10n ** 10n;

  it('Should quote the default level like no level', () => {
    const plain = pool.calculateOutGivenIn(hdxToDot, amountIn, fees());
    const full = pool.calculateOutGivenIn(
      hdxToDot,
      amountIn,
      fees({ assetInSlipFeeLevel: 100, assetOutSlipFeeLevel: 100 })
    );
    expect(full).toStrictEqual(plain);
  });

  it('Should charge more slip for a raised level on either side', () => {
    const plain = pool.calculateOutGivenIn(hdxToDot, amountIn, fees());
    const raisedIn = pool.calculateOutGivenIn(
      hdxToDot,
      amountIn,
      fees({ assetInSlipFeeLevel: 200 })
    );
    const raisedOut = pool.calculateOutGivenIn(
      hdxToDot,
      amountIn,
      fees({ assetOutSlipFeeLevel: 200 })
    );
    expect(raisedIn < plain).toBe(true);
    expect(raisedOut < plain).toBe(true);

    const buy = pool.calculateInGivenOut(hdxToDot, amountOut, fees());
    const buyRaised = pool.calculateInGivenOut(
      hdxToDot,
      amountOut,
      fees({ assetInSlipFeeLevel: 200, assetOutSlipFeeLevel: 200 })
    );
    expect(buyRaised > buy).toBe(true);
  });

  it('Should drop the slip fee at level 0', () => {
    const noSlip = pool.calculateOutGivenIn(hdxToDot, amountIn, {
      ...fees(),
      maxSlipFee: FeeUtils.fromPermill(0),
    });
    const zero = pool.calculateOutGivenIn(
      hdxToDot,
      amountIn,
      fees({ assetInSlipFeeLevel: 0, assetOutSlipFeeLevel: 0 })
    );
    expect(zero).toStrictEqual(noSlip);
  });

  it('Should apply the out level to hub asset trades', () => {
    const lrnaIn = 10_000n * 10n ** 12n;
    const plain = pool.calculateOutGivenIn(lrnaToDot, lrnaIn, fees());
    const raised = pool.calculateOutGivenIn(
      lrnaToDot,
      lrnaIn,
      fees({ assetOutSlipFeeLevel: 200 })
    );
    const ignored = pool.calculateOutGivenIn(
      lrnaToDot,
      lrnaIn,
      fees({ assetInSlipFeeLevel: 200 })
    );
    expect(raised < plain).toBe(true);
    expect(ignored).toStrictEqual(plain);
  });
});
