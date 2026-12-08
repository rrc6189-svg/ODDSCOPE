/**
 * Cross-check published RTP claims in the game rule registry against the engine's exact values.
 * Only claims that name a single bet and value are checked; everything else is reported as "not checkable".
 * A mismatch is not hidden or "fixed": it is reported, and the registry records it as a source conflict.
 */
import { MODEL_PRESETS, analyzeBet, buildModel, findPreset, findRegistryRecord } from '@oddscope/games';

export interface RtpCheck {
  recordId: string;
  presetKey: string;
  betId: string;
  claim: string;
  claimedPercent: number;
  enginePercent: number;
  /** |claimed − engine| ≤ tolerance (claims are printed with 2 decimals → 0.006 percentage points). */
  consistent: boolean;
  source: string;
}

/** Explicit mapping from a published claim to the bet it describes. */
const CLAIMS: { recordId: string; presetKey: string; betId: string; claimedPercent: number; claim: string; source: string }[] = [
  { recordId: 'roulette-european', presetKey: 'roulette-european', betId: 'red', claimedPercent: 97.3, claim: '하우스 엣지 2.7%', source: 'onca-roulette' },
  { recordId: 'roulette-european', presetKey: 'roulette-european', betId: 'straight-17', claimedPercent: 97.3, claim: '하우스 엣지 2.7%', source: 'onca-roulette' },
  { recordId: 'roulette-american', presetKey: 'roulette-american', betId: 'red', claimedPercent: 94.74, claim: '하우스 엣지 5.26%', source: 'onca-roulette' },
  { recordId: 'bac-bo', presetKey: 'bacbo-evolution', betId: 'player', claimedPercent: 98.87, claim: '최대 98.87%', source: 'onca-bacbo' },
  { recordId: 'dragon-tiger', presetKey: 'dragontiger-evolution', betId: 'dragon', claimedPercent: 96.27, claim: '드래곤·타이거 96.27%', source: 'onca-dragon-tiger' },
  { recordId: 'dragon-tiger', presetKey: 'dragontiger-evolution', betId: 'tie', claimedPercent: 89.64, claim: '타이 89.64%', source: 'onca-dragon-tiger' },
  { recordId: 'dragon-tiger', presetKey: 'dragontiger-evolution', betId: 'suited-tie', claimedPercent: 86.02, claim: '수티드 타이 86.02%', source: 'onca-dragon-tiger' },
  { recordId: 'baccarat-standard', presetKey: 'baccarat-player-banker-pair', betId: 'player-pair', claimedPercent: 89.6386, claim: '8덱 페어 하우스 엣지 10.3614%', source: 'woo-baccarat-pair' },
  { recordId: 'baccarat-standard', presetKey: 'baccarat-player-banker-pair', betId: 'banker-pair', claimedPercent: 89.6386, claim: '8덱 페어 하우스 엣지 10.3614%', source: 'woo-baccarat-pair' },
  { recordId: 'baccarat-no-commission', presetKey: 'baccarat-no-commission', betId: 'banker', claimedPercent: 98.94, claim: '98.94% (베팅 미기재)', source: 'onca-no-commission' },
  { recordId: 'baccarat-no-commission', presetKey: 'baccarat-no-commission', betId: 'player', claimedPercent: 98.94, claim: '98.94% (베팅 미기재)', source: 'onca-no-commission' },
  { recordId: 'baccarat-standard', presetKey: 'baccarat-standard', betId: 'banker', claimedPercent: 98.94, claim: '일반 바카라 98.94% (라이트닝 페이지의 비교값)', source: 'onca-lightning-baccarat' },
  { recordId: 'baccarat-standard', presetKey: 'baccarat-standard', betId: 'player', claimedPercent: 98.76, claim: '일반 바카라 98.76% (라이트닝 페이지의 비교값)', source: 'onca-lightning-baccarat' },
];

export const PHASE4_SIDE_REFERENCES = [
  { presetKey: 'baccarat-player-banker-pair', main: 'banker', side: 'player-pair', numerator: 6_448n, denominator: 86_320n, payout: 11 },
  { presetKey: 'baccarat-player-banker-pair', main: 'banker', side: 'banker-pair', numerator: 6_448n, denominator: 86_320n, payout: 11 },
  { presetKey: 'baccarat-super-six', main: 'banker', side: 'super-six', numerator: 269_232_304_455_680n, denominator: 4_998_398_275_503_360n, payout: 15 },
  { presetKey: 'dragontiger-evolution', main: 'dragon', side: 'suited-tie', numerator: 7n, denominator: 415n, payout: 50 },
] as const;

export function registryRtpChecks(tolerancePoints = 0.006): RtpCheck[] {
  return CLAIMS.map((c) => {
    if (!findRegistryRecord(c.recordId)) throw new Error(`unknown registry record ${c.recordId}`);
    const preset = findPreset(c.presetKey);
    if (!preset) throw new Error(`unknown preset ${c.presetKey}`);
    const a = analyzeBet(buildModel(preset.spec), c.betId);
    const enginePercent = (1 - a.houseEdge) * 100;
    return { ...c, enginePercent, consistent: Math.abs(enginePercent - c.claimedPercent) <= tolerancePoints, source: c.source };
  });
}

/** Fan Tan: every bet's RTP must lie in the published range 96.25–98.75 %. */
export function fanTanRangeCheck(): { betId: string; rtpPercent: number; inRange: boolean }[] {
  const preset = MODEL_PRESETS.find((p) => p.key === 'fantan-classic')!;
  const model = buildModel(preset.spec);
  return model.bets.map((b) => {
    const r = (1 - analyzeBet(model, b.id).houseEdge) * 100;
    return { betId: b.id, rtpPercent: r, inRange: r >= 96.25 - 1e-9 && r <= 98.75 + 1e-9 };
  });
}
