import { getSlipFeeLevels, toSlipFeeLevels } from './utils';

describe('Omnipool slip fee level utils', () => {
  it('Should read a single level for both directions', () => {
    expect(toSlipFeeLevels(150)).toStrictEqual({ levelIn: 150, levelOut: 150 });
  });

  it('Should read split levels', () => {
    expect(toSlipFeeLevels({ level_in: 200, level_out: 10 })).toStrictEqual({
      levelIn: 200,
      levelOut: 10,
    });
  });

  it('Should take the in level of the sold asset and the out level of the bought asset', () => {
    const levels = new Map([
      [5, { levelIn: 200, levelOut: 10 }],
      [10, { levelIn: 30, levelOut: 40 }],
    ]);
    expect(getSlipFeeLevels(5, 10, (id) => levels.get(id))).toStrictEqual({
      assetInSlipFeeLevel: 200,
      assetOutSlipFeeLevel: 40,
    });
    expect(getSlipFeeLevels(0, 5, (id) => levels.get(id))).toStrictEqual({
      assetInSlipFeeLevel: undefined,
      assetOutSlipFeeLevel: 10,
    });
  });
});
