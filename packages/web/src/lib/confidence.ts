import { GAME_RULE_REGISTRY, buildModel, modelSpecKey, MODEL_PRESETS, type ModelSpec } from '@oddscope/games';
import { calcConfidence, type CalcConfidenceInput, type CalcMethod, type DataConfidence } from '@oddscope/shared';

export const RESERVOIR_LIMIT = {
  ko: '메모리 한도로 저수지 표본을 사용했습니다.',
  en: 'A reservoir sample was used because of the memory limit.',
};

export function calculationSource(data: DataConfidence, presetKey?: string | null, conflict = false) {
  const record = GAME_RULE_REGISTRY.find((r) => presetKey && r.presets.includes(presetKey));
  const secondaryOnly = record && record.officialSources.length === 0 && record.secondarySources.length > 0;
  return {
    data: secondaryOnly && data !== 'rtp-only' ? 'unverified' as const : data,
    registryStatus: conflict || record?.status === 'SOURCE_CONFLICT' ? 'SOURCE_CONFLICT' as const : record?.status,
  };
}

export function configCalculationSource(spec: ModelSpec, presetKey?: string | null) {
  const model = buildModel(spec);
  const key = presetKey ?? MODEL_PRESETS.find((p) => modelSpecKey(p.spec) === modelSpecKey(spec))?.key;
  return calculationSource(model.confidence, key, model.paytable?.status === 'conflicting-sources');
}

export function resultConfidence(
  source: Pick<CalcConfidenceInput, 'data' | 'registryStatus'>,
  method: CalcMethod,
  approximations?: CalcConfidenceInput['approximations'],
) {
  return calcConfidence({ ...source, method, approximations });
}
