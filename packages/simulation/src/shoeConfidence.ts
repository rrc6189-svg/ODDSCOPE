import { buildModel, findPreset, modelCalculationSource, type RoundModel } from '@oddscope/games';
import { calcConfidence, type CalcConfidenceResult, type I18nText } from '@oddscope/shared';

/**
 * Finite-shoe results carry the game's input verification (payouts, deck count) and the
 * study's own cut/burn parameters, which no official source fixes. Never "officially verified".
 */
export function finiteShoeConfidence(
  model: RoundModel, method: 'exact' | 'monte-carlo' = 'monte-carlo',
): CalcConfidenceResult {
  return calcConfidence({
    method,
    ...modelCalculationSource(model.confidence, model.presetKey, model.paytable?.status === 'conflicting-sources'),
    approximations: model.assumptions.slice(0, 1),
  });
}

/** Position study: card rules of the reference preset, deck count and cut/burn as chosen for the study. */
export function shoeStudyConfidence(
  game: 'baccarat' | 'dragon-tiger', study: I18nText, method: 'exact' | 'monte-carlo',
): CalcConfidenceResult {
  const key = game === 'baccarat' ? 'baccarat-standard' : 'dragontiger-evolution';
  const model = buildModel(findPreset(key)!.spec);
  return calcConfidence({ method, ...modelCalculationSource(model.confidence, key), approximations: [study] });
}
