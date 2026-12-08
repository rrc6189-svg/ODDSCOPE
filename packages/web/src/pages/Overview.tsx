import { GAME_CATALOG, MODEL_PRESETS, analyzeBet, buildModel } from '@oddscope/games';
import { STRATEGY_DEFINITIONS } from '@oddscope/strategies';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChartCard } from '../charts/ChartCard';
import { houseEdgeBars } from '../charts/builders';
import { KeyStats } from '../components/Results';
import { Card, Notice, PageHeader, Stat } from '../components/ui';
import { pct } from '../lib/format';
import { configCalculationSource, resultConfidence } from '../lib/confidence';
import { useRun } from '../state/run';

export function Overview() {
  const summary = useRun((s) => s.summary);
  const exact = useRun((s) => s.exact);
  const he = useMemo(() => {
    const items = MODEL_PRESETS.map((p) => {
      const m = buildModel(p.spec);
      const bet = m.bets.find((b) => b.id === p.defaultBet)!;
      const confidence = resultConfidence(configCalculationSource(p.spec, p.key), 'exact');
      return {
        label: `${p.short.ko.split(' · ')[0]} · ${p.short.ko.split(' · ')[1] ?? ''} — ${bet.name.ko}`,
        houseEdge: analyzeBet(m, p.defaultBet).houseEdge,
        flag: confidence.level === 'UNVERIFIED' ? '자료 미검증' : '',
      };
    });
    return houseEdgeBars(items);
  }, []);
  const lowest = useMemo(
    () =>
      MODEL_PRESETS.flatMap((p) => {
        const m = buildModel(p.spec);
        return m.bets.map((b) => ({ p, b, he: analyzeBet(m, b.id).houseEdge }));
      }).sort((a, b) => a.he - b.he)[0]!,
    [],
  );
  const implemented = GAME_CATALOG.filter((g) => g.status === 'implemented').length;
  const aggregateConfidence = resultConfidence({ data: he.table.rows.some((row) => row.includes('자료 미검증')) ? 'unverified' : 'exact-computed' }, 'exact');

  return (
    <div>
      <PageHeader
        title="개요"
        lead="ODDSCOPE는 베팅 전략의 위험을 확률과 통계로 투명하게 분석하는 가상 시뮬레이션 플랫폼입니다. 승패를 예측하지 않으며, 어떤 전략도 하우스 엣지를 없애지 못한다는 사실을 수치로 보여줍니다."
      />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="분석 가능한 게임" value={`${implemented}종`} sub={`${MODEL_PRESETS.length}개 규칙 변형`} />
        <Stat label="베팅 전략" value={`${STRATEGY_DEFINITIONS.length}종`} sub="종료 조건·제약 별도" />
        <Stat label="가장 낮은 하우스 엣지" value={pct(lowest.he, 2)} sub={`${lowest.p.short.ko} — ${lowest.b.name.ko}`} basis={aggregateConfidence} />
        <Stat label="기대값이 양수인 베팅" value="0개" sub="모든 게임·베팅에서 음수" tone="caution" basis={aggregateConfidence} />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ChartCard id="chart-overview-he" title="게임·변형별 하우스 엣지 (기본 베팅)" option={he.option} table={he.table} confidence={aggregateConfidence} height={420} note="하우스 엣지 = 베팅 1단위당 평균 손실 비율. 낮을수록 손실 속도가 느리지만 0이 되지는 않습니다." />
        <div className="space-y-3">
          <Card title="시작하기" id="start" dense>
            <ol className="space-y-2 text-[14px] text-ink-2">
              <li>
                <span className="num mr-2 text-teal">1</span>
                <Link to="/games" className="text-ink underline decoration-line-strong underline-offset-2 hover:text-teal">게임 랩</Link>에서 게임과 베팅의 확률·하우스 엣지를 확인
              </li>
              <li>
                <span className="num mr-2 text-teal">2</span>
                <Link to="/simulation" className="text-ink underline decoration-line-strong underline-offset-2 hover:text-teal">시뮬레이션 랩</Link>에서 자금·전략·종료 조건을 넣고 실행
              </li>
              <li>
                <span className="num mr-2 text-teal">3</span>
                <Link to="/risk" className="text-ink underline decoration-line-strong underline-offset-2 hover:text-teal">위험 랩</Link>에서 손실 크기와 가능성을 확인
              </li>
              <li>
                <span className="num mr-2 text-teal">4</span>
                <Link to="/strategies" className="text-ink underline decoration-line-strong underline-offset-2 hover:text-teal">전략 랩</Link>에서 같은 조건으로 전략 비교
              </li>
            </ol>
          </Card>
          <Notice tone="caution" title="꼭 기억하세요">
            목표에 도달할 확률이 높아 보여도 기대손익은 항상 음수입니다. 손실 추격(지면 베팅을 늘리기)은 손실 확률을 줄이지 않고 손실 크기를 키웁니다.
          </Notice>
        </div>
      </div>

      <div className="mt-3">
        {summary ? (
          <Card title="최근 시뮬레이션" id="last-run" actions={<Link to="/simulation" className="text-[13px] text-teal underline">자세히</Link>}>
            <KeyStats s={summary} exact={exact} />
          </Card>
        ) : null}
      </div>
    </div>
  );
}
