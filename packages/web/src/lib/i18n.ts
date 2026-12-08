import { useSettings } from '../state/settings';

/** UI chrome strings. Long-form educational content is Korean in PHASE 2 (English long-form deferred). */
const STRINGS = {
  overview: { ko: '개요', en: 'Overview' },
  gameLab: { ko: '게임 랩', en: 'Game Lab' },
  strategyLab: { ko: '전략 랩', en: 'Strategy Lab' },
  simulationLab: { ko: '시뮬레이션 랩', en: 'Simulation Lab' },
  riskLab: { ko: '위험 랩', en: 'Risk Lab' },
  learn: { ko: '학습 실험실', en: 'Learning Lab' },
  reality: { ko: '리얼리티 랩', en: 'Reality Lab' },
  knowledge: { ko: '지식', en: 'Knowledge' },
  settings: { ko: '설정', en: 'Settings' },
  beginner: { ko: '초보자', en: 'Beginner' },
  expert: { ko: '전문가', en: 'Expert' },
  mode: { ko: '보기 모드', en: 'View mode' },
  run: { ko: '시뮬레이션 실행', en: 'Run simulation' },
  cancel: { ko: '취소', en: 'Cancel' },
  exact: { ko: '정확값', en: 'Exact' },
  estimate: { ko: '추정값', en: 'Estimate' },
  virtual: { ko: '가상 시뮬레이션 · 실제 베팅 아님', en: 'Virtual simulation · not real betting' },
  menu: { ko: '메뉴', en: 'Menu' },
  tableView: { ko: '표로 보기', en: 'Show table' },
  chartView: { ko: '그래프로 보기', en: 'Show chart' },
  koOnly: { ko: '', en: 'Long-form content is in Korean in this version.' },
} as const;

export type StringKey = keyof typeof STRINGS;

export function useT(): (k: StringKey) => string {
  const locale = useSettings((s) => s.locale);
  return (k) => STRINGS[k][locale];
}
