/**
 * Serializable references to every implemented round model. A RoundModel holds BigInt rationals that do not
 * survive postMessage/JSON, so saved configs and worker messages carry a ModelSpec and the receiver rebuilds it.
 */
import { createBaccaratModel, type BaccaratOptions } from './baccarat';
import { createBaccaratEitherPairModel, type BaccaratPairOptions } from './baccaratPairs';
import { createAndarBaharModel, createDragonTigerModel, type DragonTigerVariant } from './cards';
import { createBacBoModel, createFanTanModel, createSicBoModel, type SicBoPaytable } from './dice';
import { createRouletteModel, type RouletteVariant } from './roulette';
import type { RoundModel } from './types';
import type { LocalizedText } from '@oddscope/shared';

export type ModelSpec =
  | { game: 'baccarat'; options?: BaccaratOptions }
  | { game: 'baccarat-either-pair'; options?: BaccaratPairOptions }
  | { game: 'roulette'; variant?: RouletteVariant }
  | { game: 'sic-bo'; paytable?: SicBoPaytable }
  | { game: 'dragon-tiger'; variant?: DragonTigerVariant }
  | { game: 'fan-tan' }
  | { game: 'bac-bo' }
  | { game: 'andar-bahar' };

const cache = new Map<string, RoundModel>();

/** Canonical key for a spec (stable property order). */
export function modelSpecKey(spec: ModelSpec): string {
  const sort = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, sort(x)]),
        )
      : v;
  return JSON.stringify(sort(spec));
}

export function buildModel(spec: ModelSpec): RoundModel {
  const key = modelSpecKey(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  let model: RoundModel;
  switch (spec.game) {
    case 'baccarat':
      model = createBaccaratModel(spec.options) as unknown as RoundModel;
      break;
    case 'baccarat-either-pair':
      model = createBaccaratEitherPairModel(spec.options);
      break;
    case 'roulette':
      model = createRouletteModel(spec.variant);
      break;
    case 'sic-bo':
      model = createSicBoModel(spec.paytable);
      break;
    case 'dragon-tiger':
      model = createDragonTigerModel(spec.variant);
      break;
    case 'fan-tan':
      model = createFanTanModel();
      break;
    case 'bac-bo':
      model = createBacBoModel();
      break;
    case 'andar-bahar':
      model = createAndarBaharModel();
      break;
    default: {
      const never: never = spec;
      throw new Error(`Unknown model spec: ${JSON.stringify(never)}`);
    }
  }
  cache.set(key, model);
  return model;
}

export interface ModelPreset {
  /** Stable key used in URLs and storage. */
  key: string;
  gameId: string;
  spec: ModelSpec;
  /** Bet selected by default in the labs. */
  defaultBet: string;
  short: LocalizedText;
}

/** Every implemented variant, in display order. */
export const MODEL_PRESETS: readonly ModelPreset[] = [
  { key: 'baccarat-standard', gameId: 'baccarat', spec: { game: 'baccarat' }, defaultBet: 'banker', short: { ko: '바카라 · 표준 (8덱)', en: 'Baccarat · standard (8 decks)' } },
  { key: 'baccarat-no-commission', gameId: 'baccarat', spec: { game: 'baccarat', options: { variant: 'no-commission' } }, defaultBet: 'banker', short: { ko: '바카라 · 노커미션 (6으로 승리 시 1:2)', en: 'Baccarat · no commission (6 pays 1:2)' } },
  { key: 'baccarat-either-pair', gameId: 'baccarat', spec: { game: 'baccarat-either-pair' }, defaultBet: 'banker', short: { ko: '바카라 · 이더 페어 사이드 (Playtech)', en: 'Baccarat · Either Pair side (Playtech)' } },
  { key: 'roulette-european', gameId: 'roulette', spec: { game: 'roulette', variant: 'european' }, defaultBet: 'red', short: { ko: '룰렛 · 유럽식', en: 'Roulette · European' } },
  { key: 'roulette-american', gameId: 'roulette', spec: { game: 'roulette', variant: 'american' }, defaultBet: 'red', short: { ko: '룰렛 · 미국식', en: 'Roulette · American' } },
  { key: 'roulette-la-partage', gameId: 'roulette', spec: { game: 'roulette', variant: 'french-la-partage' }, defaultBet: 'red', short: { ko: '룰렛 · 프랑스식 La Partage', en: 'Roulette · French La Partage' } },
  { key: 'roulette-en-prison', gameId: 'roulette', spec: { game: 'roulette', variant: 'french-en-prison' }, defaultBet: 'red', short: { ko: '룰렛 · 프랑스식 En Prison', en: 'Roulette · French En Prison' } },
  { key: 'sicbo-macau', gameId: 'sic-bo', spec: { game: 'sic-bo', paytable: 'macau' }, defaultBet: 'big', short: { ko: '식보 · 마카오 배당', en: 'Sic Bo · Macau pays' } },
  { key: 'sicbo-atlantic-city', gameId: 'sic-bo', spec: { game: 'sic-bo', paytable: 'atlantic-city' }, defaultBet: 'big', short: { ko: '식보 · 애틀랜틱시티 배당', en: 'Sic Bo · Atlantic City pays' } },
  { key: 'dragontiger-sa', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'sa-gaming' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · SA Gaming (타이 8:1)', en: 'Dragon Tiger · SA Gaming (tie 8:1)' } },
  { key: 'dragontiger-deltin', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'deltin' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · Deltin (타이 10:1)', en: 'Dragon Tiger · Deltin (tie 10:1)' } },
  { key: 'dragontiger-pragmatic', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'pragmatic' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · Pragmatic (타이 11:1)', en: 'Dragon Tiger · Pragmatic (tie 11:1)' } },
  { key: 'fantan-classic', gameId: 'fan-tan', spec: { game: 'fan-tan' }, defaultBet: 'kwok-1-2', short: { ko: '판탄 · 클래식 (5% 커미션)', en: 'Fan-Tan · classic (5% commission)' } },
  { key: 'bacbo-evolution', gameId: 'bac-bo', spec: { game: 'bac-bo' }, defaultBet: 'player', short: { ko: '박보 · Evolution (출처 불일치 주의)', en: 'Bac Bo · Evolution (source conflict)' } },
  { key: 'andarbahar-classic', gameId: 'andar-bahar', spec: { game: 'andar-bahar' }, defaultBet: 'andar-090', short: { ko: '안다르 바하르 · 1덱', en: 'Andar Bahar · single deck' } },
];

export function findPreset(key: string): ModelPreset | undefined {
  return MODEL_PRESETS.find((p) => p.key === key);
}
