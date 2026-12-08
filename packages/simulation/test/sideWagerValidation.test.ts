import { buildModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import { compileSession, ConfigError, defineSession, validateSessionConfig } from '../src';

describe('side wager payment validation', () => {
  it.each([9_007_199_254_740_000, 28_571_429_000])('rejects a straight-up roulette stake of %i at initial validation', (stake) => {
    const config = defineSession({
      model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red', sideWagers: [{ betId: 'straight-17', stake }],
    });
    expect(validateSessionConfig(config)).toEqual([expect.stringMatching(/사이드 베팅 "straight-17".*최대 정산액.*금액 상한/)]);
    expect(() => compileSession(config)).toThrow(ConfigError);
  });

  it('accepts the highest chip multiple whose settled payment is within the cap', () => {
    const config = defineSession({
      model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red',
      sideWagers: [{ betId: 'straight-17', stake: 28_571_428_000 }],
    });
    expect(validateSessionConfig(config)).toEqual([]);
    expect(Math.max(...compileSession(config).sideProfit)).toBe(999_999_980_000);
  });
});
