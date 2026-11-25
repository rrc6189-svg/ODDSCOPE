import { analyzeBet, buildModel, findPreset } from '@oddscope/games';
import { probLosingRunAtLeast, type SerializableSessionConfig } from '@oddscope/simulation';
import { getStrategyDefinition } from '@oddscope/strategies';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChartCard } from '../charts/ChartCard';
import { lossExceedance, streakBars, survivalCurve } from '../charts/builders';
import { SensitivityPanel } from '../components/Sensitivity';
import { Basis, Card, DataTable, Notice, PageHeader, Stat, Term } from '../components/ui';
import { freq, money, pct } from '../lib/format';
import { useRun } from '../state/run';
import { useSettings, type UnitLabel } from '../state/settings';

/**
 * Stake needed after k consecutive losses — computed by driving the strategy's own state machine
 * (the same code the simulator runs), together with the exact probability of such a streak.
 */
function streakRiskRows(config: SerializableSessionConfig, unit: UnitLabel) {
  const model = buildModel(config.model);
  const a = analyzeBet(model, config.betId);
  const q = a.pLoss / (a.pWin + a.pLoss);
  const def = getStrategyDefinition(config.strategy.id);
  const env = {
    baseUnit: config.baseUnit,
    bet: {
      pWin: a.pWin,
      pLoss: a.pLoss,
      pPush: a.pPush,
      winPayout: a.winPayout ? a.winPayout.num / a.winPayout.den : null,
      isBinary: a.isBinary,
    },
  };
  let strategy;
  try {
    strategy = def.create(config.strategy.params, env);
  } catch {
    return null;
  }
  const ctx = {
    bankroll: config.initialBankroll,
    initialBankroll: config.initialBankroll,
    available: config.initialBankroll,
    baseUnit: config.baseUnit,
    chip: config.table.chip,
    round: 0,
    targetBankroll: null,
  };
  const rows: (string | number)[][] = [];
  let cumulative = 0;
  const n = config.stop.maxRounds;
  for (let k = 1; k <= 12; k++) {
    const stake = strategy.nextStake(ctx);
    if (!(stake > 0)) break;
    cumulative += stake;
    const over = config.table.maxBet !== null && stake > config.table.maxBet;
    const broke = cumulative > config.initialBankroll;
    rows.push([
      k,
      money(stake, unit),
      money(cumulative, unit),
      pct(probLosingRunAtLeast(n, k, q), 2),
      over ? '테이블 최대 초과' : broke ? '초기 자금 초과' : '',
    ]);
    ctx.bankroll -= stake;
    ctx.available -= stake;
    ctx.round++;
    strategy.onResult('loss', stake, -stake, ctx);
    if (strategy.wantsStop) break;
  }
  return { rows, q, n };
}

export function RiskLab() {
  const s = useRun((st) => st.summary);
  const config = useRun((st) => st.config);
  const exact = useRun((st) => st.exact);
  const unit = useSettings((st) => st.unit);
  const mode = useSettings((st) => st.mode);
  const le = useMemo(() => (s ? lossExceedance(s, unit) : null), [s, unit]);
  const sv = useMemo(() => (s ? survivalCurve(s) : null), [s]);
  const sb = useMemo(() => (s ? streakBars(s) : null), [s]);
  const streak = useMemo(() => (config ? streakRiskRows(config, unit) : null), [config, unit]);

  if (!s || !config) {
    return (
      <div>
        <PageHeader title="위험 랩" lead="손실의 크기와 가능성, 지속 가능성, 연패 위험을 자세히 봅니다." />
        <Card>
          <p className="py-8 text-center text-[14px] text-muted" data-testid="risk-empty">
            먼저{' '}
            <Link to="/simulation" className="text-teal underline">
              시뮬레이션 랩
            </Link>
            에서 시뮬레이션을 실행하세요.
          </p>
        </Card>
      </div>
    );
  }
  const preset = findPreset(useRun.getState().presetKey ?? '');
  const beginner = mode === 'beginner';
  const ep = exact ? exact.expectedProfit : s.profit.mean;
  return (
    <div>
      <PageHeader
        title="위험 랩"
        lead={
          <>
            {preset?.short.ko ?? s.meta.modelId} · {getStrategyDefinition(s.meta.strategyId).name.ko} ·{' '}
            {s.meta.sessions.toLocaleString()}세션. 기대손익과 위험 지표를 함께 봅니다.
          </>
        }
      />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="risk-stats">
        <Stat
          label={<Term id="ev">기대손익</Term>}
          value={money(ep, unit, { signed: true })}
          tone="caution"
          basis={!!exact}
          sub="플레이하지 않음: 0원"
        />
        <Stat
          label="하위 1% 손익"
          value={money(s.profit.quantiles.p01, unit, { signed: true })}
          tone="caution"
          basis={false}
          sub={beginner ? '100번 중 1번은 이보다 나쁨' : undefined}
        />
        <Stat
          label="하위 5% 손익"
          value={money(s.profit.quantiles.p05, unit, { signed: true })}
          tone="caution"
          basis={false}
        />
        <Stat
          label={<Term id="cvar">CVaR 5%</Term>}
          value={money(s.profit.tail.cvar, unit, { signed: true })}
          tone="caution"
          basis={false}
          sub="나쁜 5% 결과의 평균"
        />
        <Stat
          label={<Term id="drawdown">평균 최대 낙폭</Term>}
          value={money(s.maxDrawdown.mean, unit)}
          basis={false}
          sub={`95번째 백분위 ${money(s.maxDrawdown.p95, unit)}`}
        />
        <Stat
          label="최장 연패 (평균)"
          value={s.longestLosingStreak.mean.toFixed(1)}
          basis={false}
          sub={`95번째 백분위 ${s.longestLosingStreak.p95} · 최대 ${s.longestLosingStreak.max}`}
        />
        <Stat
          label="계속할 수 없게 됨"
          value={
            beginner ? freq(s.probabilities.unableToContinue.p) : pct(s.probabilities.unableToContinue.p)
          }
          tone="caution"
          basis={false}
          sub="손실 한도·자금 부족·테이블 한도"
        />
        <Stat
          label="최악의 세션"
          value={money(s.profit.min, unit, { signed: true })}
          tone="caution"
          basis={false}
          sub={`최고 ${money(s.profit.max, unit, { signed: true })}`}
        />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {le && (
          <ChartCard
            id="chart-exceedance"
            code="E"
            title="손실 초과 확률 P(손실 ≥ x)"
            option={le.option}
            table={le.table}
            exact={false}
            note={
              s.distributions.lossExceedance.approximate
                ? '메모리 한도 초과로 표본 기반 근사입니다.'
                : '왼쪽 끝 값은 손실로 끝날 확률입니다.'
            }
          />
        )}
        {sv && (
          <ChartCard
            id="chart-survival"
            code="C"
            title="생존 곡선 — 회차별 계속 진행 중인 세션 비율"
            option={sv.option}
            table={sv.table}
            exact={false}
          />
        )}
        {sb && (
          <ChartCard
            id="chart-streak"
            code="G"
            title="세션 중 최장 연패 분포"
            option={sb.option}
            table={sb.table}
            exact={false}
          />
        )}
        {streak && (
          <Card title="연패 시 필요한 베팅액과 누적 손실" id="streak-table">
            <p className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              현재 전략의 상태 기계를 그대로 실행한 값입니다. 확률은 무승부를 제외한 패배 확률{' '}
              {pct(streak.q, 2)}로, {streak.n}판을 모두 진행할 때 그 길이 이상의 연패가 한 번이라도 나올
              확률입니다.
              <Basis exact />
            </p>
            <DataTable
              caption="연패 길이별 필요 베팅액"
              testId="streak-risk-table"
              head={['연패', '다음 베팅액', '누적 손실', '발생 확률', '경고']}
              numericCols={[0, 1, 2, 3]}
              rows={streak.rows}
            />
          </Card>
        )}
      </div>
      <div className="mt-3">
        <Card title="위험 민감도 — 입력값 하나를 바꾸면 위험이 어떻게 달라지나 (그래프 J)" id="sensitivity">
          <SensitivityPanel config={config} seed={s.meta.seed} />
        </Card>
      </div>
      <div className="mt-3">
        <Notice>
          연패 확률은 과거 결과로 다음 판을 예측한다는 뜻이 아닙니다. 매 판은 독립이며, 긴 연패가 끝난
          직후에도 다음 판의 확률은 같습니다.
        </Notice>
      </div>
    </div>
  );
}
