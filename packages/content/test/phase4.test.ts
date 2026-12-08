import { describe, expect, it } from 'vitest';
import { CHART_GUIDES, PHASE4_TEXT } from '../src';

describe('PHASE 4 explanations', () => {
  it('provides the required mode, model and chart copy', () => {
    expect(PHASE4_TEXT).toMatchObject(Object.fromEntries([
      'blackjack', 'blackjackExposure', 'shoePurpose', 'sidePurpose', 'chartGuide',
      'chartTableGuide', 'chartAxes', 'chartInterpretation', 'evVsWin', 'evVsWinTitle',
      'riskGuide', 'riskGuideTitle', 'reproduce', 'copyConfig', 'copied', 'copyFailed',
      'modelDistribution', 'tailZoom', 'convergence',
    ].map((key) => [key, expect.stringMatching(/\S/)])));
    expect(CHART_GUIDES).toMatchObject(Object.fromEntries([
      'chart-payout', 'chart-hist', 'chart-mdd', 'chart-tail', 'chart-paths',
      'chart-fan', 'chart-survival', 'chart-radar', 'chart-convergence',
    ].map((key) => [key, expect.stringMatching(/\S/)])));
  });
});
