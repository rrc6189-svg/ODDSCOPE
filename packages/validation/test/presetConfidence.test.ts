import { GAME_RULE_REGISTRY, MODEL_PRESETS, MODEL_VERIFICATION, buildModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import { calculationSource, configCalculationSource, resultConfidence } from '../../web/src/lib/confidence';

describe('preset source verification', () => {
  const results = MODEL_PRESETS.map((preset) => {
    const source = configCalculationSource(preset.spec);
    return [preset.key, resultConfidence(source, 'exact').level] as const;
  });

  it('pins the badge for every preset and requires a valid, official registry basis for EXACT', () => {
    expect(Object.fromEntries(results)).toEqual({
      'baccarat-standard': 'PARTIAL',
      'baccarat-no-commission': 'PARTIAL',
      'baccarat-either-pair': 'UNVERIFIED',
      'baccarat-player-banker-pair': 'PARTIAL',
      'baccarat-super-six': 'PARTIAL',
      'roulette-european': 'EXACT',
      'roulette-american': 'UNVERIFIED',
      'roulette-la-partage': 'EXACT',
      'roulette-en-prison': 'UNVERIFIED',
      'sicbo-macau': 'UNVERIFIED',
      'sicbo-atlantic-city': 'UNVERIFIED',
      'dragontiger-sa': 'UNVERIFIED',
      'dragontiger-deltin': 'UNVERIFIED',
      'dragontiger-pragmatic': 'UNVERIFIED',
      'dragontiger-evolution': 'PARTIAL',
      'fantan-classic': 'UNVERIFIED',
      'bacbo-evolution': 'UNVERIFIED',
      'andarbahar-classic': 'UNVERIFIED',
      'blackjack-assumed-s17': 'UNVERIFIED',
    });
    expect(Object.keys(MODEL_VERIFICATION).sort()).toEqual(MODEL_PRESETS.map(({ key }) => key).sort());
    const unsupportedExact = results.filter(([key, level]) => {
      const verification = MODEL_VERIFICATION[key]!;
      return level === 'EXACT' && (
        verification.payouts !== 'official' || verification.distribution !== 'official' ||
        !GAME_RULE_REGISTRY.some((record) => record.id === verification.registryId && record.presets.includes(key) &&
          record.status === 'VERIFIED' && record.officialSources.length > 0)
      );
    });
    expect(unsupportedExact).toHaveLength(0);
  });

  it('shows both the exact method and the deck assumption, and flags an unlinked custom model', () => {
    const standard = resultConfidence(configCalculationSource({ game: 'baccarat' }), 'exact', undefined, 'dp');
    expect(standard).toMatchObject({ level: 'PARTIAL', methodLabel: { ko: '정확 DP' }, dataLabel: { ko: '일부 가정' } });
    expect(standard.reasons).toContainEqual(expect.objectContaining({ ko: '덱 수 8덱 가정' }));
    const custom = { game: 'baccarat', options: { decks: 6 } } as const;
    const unlinked = resultConfidence(calculationSource(buildModel(custom).confidence, buildModel(custom).presetKey), 'exact');
    expect(unlinked.level).toBe('UNVERIFIED');
    expect(unlinked.reasons).toContainEqual(expect.objectContaining({ ko: '보조 출처 수치 하의 정확값' }));
  });
});
