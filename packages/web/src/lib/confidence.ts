import { buildModel, modelCalculationSource, type ModelSpec } from '@oddscope/games';
import { calcConfidence, type CalcConfidenceInput, type CalcMethod, type ExactCalcMethod } from '@oddscope/shared';

export const RESERVOIR_LIMIT = {
  ko: '메모리 한도로 저수지 표본을 사용했습니다.',
  en: 'A reservoir sample was used because of the memory limit.',
};

export const calculationSource = modelCalculationSource;

export function configCalculationSource(spec: ModelSpec) {
  const model = buildModel(spec);
  return calculationSource(model.confidence, model.presetKey, model.paytable?.status === 'conflicting-sources');
}

export function resultConfidence(
  source: Pick<CalcConfidenceInput, 'data' | 'registryStatus' | 'verification'>,
  method: CalcMethod,
  approximations?: CalcConfidenceInput['approximations'],
  exactMethod?: ExactCalcMethod,
) {
  return calcConfidence({ ...source, method, approximations, exactMethod });
}
