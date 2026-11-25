import { describe, expect, it } from 'vitest';
import { GAME_RULE_REGISTRY, MODEL_PRESETS, REGISTRY_SOURCES, UNREACHED_SOURCES, validateRegistry } from '@oddscope/games';
import { fanTanRangeCheck, registryRtpChecks } from '../src/registryCheck';

describe('game rule registry', () => {
  it('is internally consistent (sources exist, statuses match implementation)', () => {
    expect(validateRegistry(MODEL_PRESETS.map((p) => p.key))).toEqual([]);
  });

  it('every Evolution-relevant preset is covered by a registry record', () => {
    const covered = new Set(GAME_RULE_REGISTRY.flatMap((r) => r.presets));
    // Either Pair (Playtech), Macau/AC sic bo and SA/Deltin dragon tiger are non-Evolution reference models.
    const nonEvolution = ['baccarat-either-pair', 'sicbo-macau', 'sicbo-atlantic-city', 'dragontiger-sa', 'dragontiger-deltin'];
    for (const p of MODEL_PRESETS) if (!nonEvolution.includes(p.key)) expect(covered.has(p.key), p.key).toBe(true);
  });

  it('never gives a distribution-free game a verified status', () => {
    for (const r of GAME_RULE_REGISTRY) {
      if (r.probabilityModel === 'random-multiplier') expect(['INSUFFICIENT_DATA', 'NOT_IMPLEMENTED']).toContain(r.status);
    }
  });

  it('marks providers that only secondary sources attribute to Evolution as unconfirmed', () => {
    for (const r of GAME_RULE_REGISTRY) {
      if (r.officialSources.length === 0 && r.provider.startsWith('Evolution')) expect(r.providerStatus, r.id).toBe('official-mention');
    }
    expect(GAME_RULE_REGISTRY.filter((r) => r.providerStatus === 'unconfirmed').map((r) => r.id)).toEqual(
      expect.arrayContaining(['baccarat-always-8', 'bac-bo-lightning']),
    );
  });

  it('does not cite unreachable pages as read', () => {
    const read = new Set(REGISTRY_SOURCES.map((s) => s.url));
    for (const u of UNREACHED_SOURCES) expect(read.has(u.url)).toBe(false);
  });

  it('keeps the Bac Bo source-conflict flag (decision: until the official pay table is confirmed)', () => {
    expect(GAME_RULE_REGISTRY.find((r) => r.id === 'bac-bo')!.status).toBe('SOURCE_CONFLICT');
  });
});

describe('published RTP claims vs exact engine values', () => {
  const checks = registryRtpChecks();
  const by = (rec: string, bet: string) => checks.find((c) => c.recordId === rec && c.betId === bet)!;

  it('roulette, Bac Bo and Evolution Dragon Tiger claims match the engine', () => {
    for (const [rec, bet] of [
      ['roulette-european', 'red'],
      ['roulette-american', 'red'],
      ['bac-bo', 'player'],
      ['dragon-tiger', 'dragon'],
      ['dragon-tiger', 'tie'],
      ['dragon-tiger', 'suited-tie'],
    ] as const) {
      expect(by(rec, bet).consistent, `${rec}/${bet}`).toBe(true);
    }
  });

  it('flags the No Commission 98.94% claim as inconsistent with every bet (recorded as a conflict)', () => {
    expect(by('baccarat-no-commission', 'banker').consistent).toBe(false);
    expect(by('baccarat-no-commission', 'player').consistent).toBe(false);
    const rec = GAME_RULE_REGISTRY.find((r) => r.id === 'baccarat-no-commission')!;
    expect(rec.conflicts.some((c) => c.topic.includes('98.94'))).toBe(true);
  });

  it('standard baccarat: banker 98.94 % and player 98.76 % (the Lightning page labels them the other way round)', () => {
    expect(by('baccarat-standard', 'banker').consistent).toBe(true);
    expect(by('baccarat-standard', 'player').consistent).toBe(true);
  });

  it('Fan Tan bets all fall in the published 96.25–98.75 % range', () => {
    for (const r of fanTanRangeCheck()) expect(r.inRange, r.betId).toBe(true);
  });
});
