import { DEFERRED_GAMES, GAME_CATALOG, GAME_RULE_REGISTRY, MODEL_PRESETS, buildModel, findRegistryRecord, missingForModel } from '@oddscope/games';
import { calcConfidence } from '@oddscope/shared';
import { defineSession, simulate } from '@oddscope/simulation';
import { STRATEGY_DEFINITIONS } from '@oddscope/strategies';
import { describe, expect, it } from 'vitest';
import { GLOSSARY, KNOWLEDGE, ORIGINAL_30, STRATEGY_GUIDE, naturalFrequency, templateExplanation, templateProvider } from '../src';

describe('strategy encyclopedia', () => {
  it('has a complete entry for every registered strategy', () => {
    for (const d of STRATEGY_DEFINITIONS) {
      const g = STRATEGY_GUIDE[d.id];
      expect(g, d.id).toBeDefined();
      for (const [k, v] of Object.entries(g!)) expect(String(v).length, `${d.id}.${k}`).toBeGreaterThan(0);
    }
  });
  it('no entry promises profit or claims to beat the house edge', () => {
    const banned = /(필승|수익 보장|확실히 이|무조건 이|guaranteed)/;
    for (const g of Object.values(STRATEGY_GUIDE)) expect(JSON.stringify(g)).not.toMatch(banned);
    for (const a of KNOWLEDGE) expect(JSON.stringify(a)).not.toMatch(banned);
  });
  it('every non-baseline strategy states that sizing cannot make negative EV positive', () => {
    for (const g of Object.values(STRATEGY_GUIDE)) {
      if (['kelly', 'fractional-kelly', 'no-play'].includes(g.id)) continue;
      expect(g.expectedValue, g.id).toMatch(/음의 기대값을 양수로 만들 수 없습니다/);
    }
  });
});

describe('30-item tracking', () => {
  it('tracks all 30 original items and each maps to something that exists', () => {
    expect(ORIGINAL_30.map((i) => i.no)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    const ids = new Set<string>(STRATEGY_DEFINITIONS.map((d) => d.id));
    for (const item of ORIGINAL_30) {
      if (item.classification === 'stop-rule') continue;
      const first = item.implementedAs.split(/[ /(]/)[0]!;
      expect(ids.has(first), `${item.no} ${item.name} → ${first}`).toBe(true);
    }
  });
});

describe('knowledge and glossary', () => {
  it('covers the required topics', () => {
    const ids = KNOWLEDGE.map((a) => a.id);
    for (const t of ['expected-value', 'house-edge', 'gamblers-fallacy', 'law-of-large-numbers', 'responsible']) expect(ids).toContain(t);
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(15);
    expect(JSON.stringify(KNOWLEDGE)).toContain('1336');
  });
});

describe('catalog', () => {
  it('keeps implemented decision games assumption-labeled and unsupported games deferred', () => {
    const presets = new Map(MODEL_PRESETS.map((p) => [p.key, p]));
    for (const g of GAME_CATALOG) {
      if (g.engine === 'random-multiplier') expect(g.status, g.gameId).not.toBe('implemented');
      if (g.status !== 'implemented') continue;
      expect(g.presets?.length, g.gameId).toBeGreaterThan(0);
      for (const key of g.presets!) {
        const preset = presets.get(key);
        expect(preset, key).toBeDefined();
        if (g.engine !== 'player-decision') continue;
        expect(preset!.short.ko, key).toContain('가정 규칙');
        const model = buildModel(preset!.spec);
        expect(model.confidence, key).toBe('unverified');
        expect(model.assumptions.length, key).toBeGreaterThan(0);
        const records = GAME_RULE_REGISTRY.filter((r) => r.presets.includes(key));
        expect(records.length, key).toBeGreaterThan(0);
        for (const record of records) {
          expect(record.assumptions.length, record.id).toBeGreaterThan(0);
          expect(record.status, record.id).not.toBe('VERIFIED');
          expect(calcConfidence({ method: 'exact', data: model.confidence, registryStatus: record.status }).level).toBe('UNVERIFIED');
        }
      }
    }
    expect(GAME_CATALOG.filter((g) => g.engine === 'player-decision' && g.status === 'implemented').map((g) => g.gameId))
      .toEqual(['blackjack']);

    for (const id of ['casino-holdem', 'teen-patti', 'texas-holdem-bonus', 'dream-catcher']) {
      expect(DEFERRED_GAMES.find((g) => g.id === id)?.reason.ko, id).toBeTruthy();
      expect(MODEL_PRESETS.some((p) => p.gameId === id), id).toBe(false);
      const record = findRegistryRecord(id);
      if (record || id !== 'texas-holdem-bonus') expect(record?.implementation, id).toMatch(/^(interface-only|not-implemented)$/);
    }
    expect(DEFERRED_GAMES.find((g) => g.id === 'dream-catcher')?.reason.ko).toContain('공식 베팅별 RTP');
  });
  it('an RTP-only multiplier spec is reported as incomplete', () => {
    const missing = missingForModel({
      kind: 'random-multiplier',
      gameId: 'x',
      segments: [{ id: '1', probability: null, basePays: 1 }],
      multiplierDistribution: null,
      publishedRtp: 0.96,
      sources: [],
    });
    expect(missing.join(' ')).toMatch(/multiplier distribution/);
  });
});

describe('template explanations', () => {
  const s = simulate({
    config: defineSession({
      strategy: { id: 'martingale' },
      stop: { targetProfit: 5_000, stopLoss: 20_000, maxRounds: 50, maxLosingStreak: null, maxWinningStreak: null, time: null },
    }),
    sessions: 5_000,
    seed: 5,
  });
  it('beginner text uses natural frequencies and states the average loss', () => {
    const e = templateExplanation({ summary: s, mode: 'beginner', unit: '원' });
    const all = e.sections.map((x) => x.text).join(' ');
    expect(all).toMatch(/100번 중 약/);
    expect(all).toMatch(/표본평균 손익은 −[\d,]+원이며 평균적으로 손실입니다/);
    expect(all).toMatch(/목표 도달 확률이 높아도 이번 표본의 평균 손익은 음수입니다/);
    // Engine warnings are rendered in Korean, never as raw English sentences.
    expect(all).not.toMatch(/[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/);
  });
  it('expert text includes CIs, CVaR and the seed; the provider is local', async () => {
    const e = await templateProvider.explain({ summary: s, mode: 'expert', unit: '원' });
    const all = e.sections.map((x) => x.text).join(' ');
    expect(all).toMatch(/95% CI/);
    expect(all).toMatch(/CVaR/);
    expect(all).toMatch(/시드 5/);
    expect(templateProvider.remote).toBe(false);
  });
  it('natural frequency wording', () => {
    expect(naturalFrequency(0.234)).toBe('100번 중 약 23번');
    expect(naturalFrequency(0.004)).toBe('1,000번 중 약 4번');
    expect(naturalFrequency(0)).toBe('거의 일어나지 않음');
  });
});
