/**
 * Serializable references to every implemented round model. A RoundModel holds BigInt rationals that do not
 * survive postMessage/JSON, so saved configs and worker messages carry a ModelSpec and the receiver rebuilds it.
 */
import { createBaccaratModel, dealBaccarat, type BaccaratOptions } from './baccarat';
import { createBaccaratEitherPairModel, createBaccaratPlayerBankerPairModel, pairFlags, type BaccaratPairOptions } from './baccaratPairs';
import { createBlackjackModel, type BlackjackRules } from './blackjack';
import { createAndarBaharModel, createDragonTigerModel, DRAGON_TIGER_RULES, dragonTigerOutcome, type DragonTigerVariant } from './cards';
import { createBacBoModel, createFanTanModel, createSicBoModel, type SicBoPaytable } from './dice';
import { createRouletteModel, type RouletteVariant } from './roulette';
import { createShoeRules, ShuffledShoe, type ShoeOptions } from './shoe';
import type { RoundModel } from './types';
import type { LocalizedText } from '@oddscope/shared';

export type ShoeModelSpec =
  | { game: 'baccarat'; options?: BaccaratOptions; shoe?: ShoeOptions }
  | { game: 'baccarat-either-pair'; options?: BaccaratPairOptions; shoe?: ShoeOptions }
  | { game: 'baccarat-player-banker-pair'; decks?: number; shoe?: ShoeOptions }
  | { game: 'dragon-tiger'; variant?: DragonTigerVariant; shoe?: ShoeOptions };

export type ModelSpec =
  | ShoeModelSpec
  | { game: 'blackjack'; rules?: BlackjackRules }
  | { game: 'roulette'; variant?: RouletteVariant }
  | { game: 'sic-bo'; paytable?: SicBoPaytable }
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
    case 'baccarat-player-banker-pair':
      model = createBaccaratPlayerBankerPairModel(spec.decks);
      break;
    case 'blackjack':
      model = createBlackjackModel(spec.rules);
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
  if ((spec.game === 'baccarat' || spec.game === 'baccarat-either-pair' ||
    spec.game === 'baccarat-player-banker-pair' || spec.game === 'dragon-tiger') && spec.shoe !== undefined) {
    model = finiteShoeModel(model, spec);
  }
  const baseKey = modelSpecKey('shoe' in spec ? { ...spec, shoe: undefined } : spec);
  const preset = MODEL_PRESETS.find((entry) => modelSpecKey(entry.spec) === baseKey);
  if (preset) model = { ...model, presetKey: preset.key };
  cache.set(key, model);
  return model;
}

function finiteShoeModel(model: RoundModel, spec: ShoeModelSpec): RoundModel {
  const dragonTiger = spec.game === 'dragon-tiger';
  const decks = dragonTiger ? DRAGON_TIGER_RULES[spec.variant ?? 'pragmatic'].decks
    : (spec.game === 'baccarat-player-banker-pair' ? spec.decks : spec.options?.decks) ?? 8;
  const rules = createShoeRules(decks, dragonTiger ? 'dragon-tiger' : 'baccarat', spec.shoe);
  const indices = new Map(model.outcomes.map((o, i) => [o.id, i]));
  return {
    ...model,
    id: `${model.id}-shoe-${rules.cutRemaining}-${Number(rules.burn)}`,
    sequenceModel: 'finite-shoe',
    assumptions: [
      {
        ko: `유한 슈 연구 가정 · ${decks}덱, 컷 뒤 ${rules.cutRemaining}장, 번 카드 ${rules.burn ? '사용' : '생략'}. 컷을 지난 판을 마치고 다음 판 전에 새 슈를 섞습니다.`,
        en: `Finite-shoe study assumptions: ${decks} decks, cut ${rules.cutRemaining} cards from the end, burn ${rules.burn ? 'enabled' : 'disabled'}. A round crossing the cut finishes before reshuffling.`,
      },
      {
        ko: '번을 사용하면 첫 카드와 그 값만큼 추가로 버립니다. 10·J·Q·K는 10장입니다. 최대 필요 장수가 부족해도 새 슈를 섞습니다.',
        en: 'When burning, discard the first card plus its value in cards (10 for 10/J/Q/K). Reshuffle also if fewer cards than the maximum possible deal remain.',
      },
    ],
    limitations: [{
      ko: '확률표는 번 이전 새 슈 기준이며, 슈 분석은 여러 무작위 슈를 집계합니다.',
      en: 'The probability table is for a fresh shoe before burning. Shoe studies aggregate many randomized shoes.',
    }],
    createOutcomeSampler(rng) {
      let shoe: ShuffledShoe | undefined;
      const draw = () => shoe!.draw();
      return () => {
        if (!shoe?.canStartRound) shoe = new ShuffledShoe(rules, rng);
        if (dragonTiger) return indices.get(dragonTigerOutcome(draw(), draw()))!;
        const { outcome, playerPair, bankerPair } = dealBaccarat(draw);
        if (spec.game === 'baccarat-either-pair') return indices.get(`${outcome}|${playerPair || bankerPair ? 'PAIR' : 'NOPAIR'}`)!;
        if (spec.game === 'baccarat-player-banker-pair') return indices.get(`${outcome}|${pairFlags(playerPair, bankerPair)}`)!;
        return indices.get(outcome)!;
      };
    },
  };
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
  { key: 'baccarat-player-banker-pair', gameId: 'baccarat', spec: { game: 'baccarat-player-banker-pair' }, defaultBet: 'banker', short: { ko: '바카라 · 플레이어/뱅커 페어 (Evolution)', en: 'Baccarat · Player/Banker Pair (Evolution)' } },
  { key: 'baccarat-super-six', gameId: 'baccarat', spec: { game: 'baccarat', options: { variant: 'no-commission', superSix: true } }, defaultBet: 'banker', short: { ko: '바카라 · 노커미션 슈퍼 6 (Evolution)', en: 'Baccarat · No Commission Super 6 (Evolution)' } },
  { key: 'roulette-european', gameId: 'roulette', spec: { game: 'roulette', variant: 'european' }, defaultBet: 'red', short: { ko: '룰렛 · 유럽식', en: 'Roulette · European' } },
  { key: 'roulette-american', gameId: 'roulette', spec: { game: 'roulette', variant: 'american' }, defaultBet: 'red', short: { ko: '룰렛 · 미국식', en: 'Roulette · American' } },
  { key: 'roulette-la-partage', gameId: 'roulette', spec: { game: 'roulette', variant: 'french-la-partage' }, defaultBet: 'red', short: { ko: '룰렛 · 프랑스식 La Partage', en: 'Roulette · French La Partage' } },
  { key: 'roulette-en-prison', gameId: 'roulette', spec: { game: 'roulette', variant: 'french-en-prison' }, defaultBet: 'red', short: { ko: '룰렛 · 프랑스식 En Prison', en: 'Roulette · French En Prison' } },
  { key: 'sicbo-macau', gameId: 'sic-bo', spec: { game: 'sic-bo', paytable: 'macau' }, defaultBet: 'big', short: { ko: '식보 · 마카오 배당', en: 'Sic Bo · Macau pays' } },
  { key: 'sicbo-atlantic-city', gameId: 'sic-bo', spec: { game: 'sic-bo', paytable: 'atlantic-city' }, defaultBet: 'big', short: { ko: '식보 · 애틀랜틱시티 배당', en: 'Sic Bo · Atlantic City pays' } },
  { key: 'dragontiger-sa', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'sa-gaming' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · SA Gaming (타이 8:1)', en: 'Dragon Tiger · SA Gaming (tie 8:1)' } },
  { key: 'dragontiger-deltin', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'deltin' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · Deltin (타이 10:1)', en: 'Dragon Tiger · Deltin (tie 10:1)' } },
  { key: 'dragontiger-pragmatic', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'pragmatic' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · Pragmatic (타이 11:1)', en: 'Dragon Tiger · Pragmatic (tie 11:1)' } },
  { key: 'dragontiger-evolution', gameId: 'dragon-tiger', spec: { game: 'dragon-tiger', variant: 'evolution' }, defaultBet: 'dragon', short: { ko: '드래곤 타이거 · Evolution (수티드 타이 50:1)', en: 'Dragon Tiger · Evolution (Suited Tie 50:1)' } },
  { key: 'fantan-classic', gameId: 'fan-tan', spec: { game: 'fan-tan' }, defaultBet: 'kwok-1-2', short: { ko: '판탄 · 클래식 (5% 커미션)', en: 'Fan-Tan · classic (5% commission)' } },
  { key: 'bacbo-evolution', gameId: 'bac-bo', spec: { game: 'bac-bo' }, defaultBet: 'player', short: { ko: '박보 · Evolution (출처 불일치 주의)', en: 'Bac Bo · Evolution (source conflict)' } },
  { key: 'andarbahar-classic', gameId: 'andar-bahar', spec: { game: 'andar-bahar' }, defaultBet: 'andar-090', short: { ko: '안다르 바하르 · 1덱', en: 'Andar Bahar · single deck' } },
  { key: 'blackjack-assumed-s17', gameId: 'blackjack', spec: { game: 'blackjack' }, defaultBet: 'main', short: { ko: '블랙잭 · 가정 규칙 S17', en: 'Blackjack · assumed rules S17' } },
];

export function findPreset(key: string): ModelPreset | undefined {
  return MODEL_PRESETS.find((p) => p.key === key);
}
