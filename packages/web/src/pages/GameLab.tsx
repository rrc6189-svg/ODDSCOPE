import {
  GAME_CATALOG,
  MODEL_PRESETS,
  analyzeBet,
  buildModel,
  findPreset,
  payoutValue,
} from '@oddscope/games';
import { useMemo, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { houseEdgeBars, payoutDistribution } from '../charts/builders';
import { presetOptions } from '../components/ConfigForm';
import { RegistryView } from '../components/Registry';
import {
  Basis,
  Card,
  DataTable,
  Field,
  Notice,
  PageHeader,
  Select,
  TabPanel,
  Tabs,
  Term,
} from '../components/ui';
import { freq, num, pct } from '../lib/format';
import { calculationSource, resultConfidence } from '../lib/confidence';
import { useLab } from '../state/lab';
import { useSettings } from '../state/settings';

const PAYTABLE_LABEL: Record<string, string> = {
  'rule-derived': '규칙에서 직접 유도',
  'single-source': '단일 출처 확인',
  'multi-source': '복수 출처 일치',
  'conflicting-sources': '출처 불일치 — 주의',
};

export function GameLab() {
  const inputs = useLab((s) => s.inputs);
  const setPreset = useLab((s) => s.setPreset);
  const update = useLab((s) => s.update);
  const mode = useSettings((s) => s.mode);
  const [tab, setTab] = useState<'analysis' | 'registry'>('analysis');
  const [presetKey, setKey] = useState(inputs.presetKey);
  const preset = findPreset(presetKey) ?? MODEL_PRESETS[0]!;
  const model = useMemo(() => buildModel(preset.spec), [preset]);
  const confidence = resultConfidence(calculationSource(model.confidence, preset.key, model.paytable?.status === 'conflicting-sources'), 'exact');
  const [betId, setBetId] = useState(
    model.bets.some((b) => b.id === inputs.betId) ? inputs.betId : preset.defaultBet,
  );
  const bet = model.bets.find((b) => b.id === betId) ?? model.bets[0]!;
  const analyses = useMemo(() => model.bets.map((b) => ({ bet: b, a: analyzeBet(model, b.id) })), [model]);
  const dist = useMemo(() => payoutDistribution(model, bet.id), [model, bet.id]);
  const heBars = useMemo(
    () => houseEdgeBars(analyses.map(({ bet: b, a }) => ({ label: b.name.ko, houseEdge: a.houseEdge }))),
    [analyses],
  );
  const allGames = useMemo(
    () =>
      houseEdgeBars(
        MODEL_PRESETS.map((p) => {
          const m = buildModel(p.spec);
          return {
            label: `${p.short.ko} — ${m.bets.find((b) => b.id === p.defaultBet)!.name.ko}`,
            houseEdge: analyzeBet(m, p.defaultBet).houseEdge,
            flag: resultConfidence(calculationSource(m.confidence, p.key, m.paytable?.status === 'conflicting-sources'), 'exact').level === 'UNVERIFIED' ? '자료 미검증' : '',
          };
        }),
      ),
    [],
  );
  const a = analyzeBet(model, bet.id);
  const expert = mode === 'expert';
  const changePreset = (k: string) => {
    setKey(k);
    const p = findPreset(k)!;
    setBetId(p.defaultBet);
  };

  return (
    <div>
      <PageHeader
        title="게임 랩"
        lead="게임별 결과 공간, 확률, 배당, 기대값, 하우스 엣지, 분산을 확인합니다. 계산 유형과 출처 검증 상태를 함께 표시합니다."
        actions={
          <button
            type="button"
            data-testid="use-in-simulation"
            className="min-h-10 cursor-pointer rounded-md border border-teal/60 px-3 text-sm text-teal hover:bg-teal/10"
            onClick={() => {
              setPreset(presetKey);
              update({ betId: bet.id });
            }}
          >
            이 게임·베팅으로 시뮬레이션 설정
          </button>
        }
      />
      <Tabs
        label="게임 랩 보기"
        idPrefix="gamelab"
        value={tab}
        onChange={setTab}
        tabs={[
          ['analysis', '게임 분석'],
          ['registry', '규칙 레지스트리·출처'],
        ]}
      />
      <TabPanel idPrefix="gamelab" value={tab}>
        {tab === 'registry' && <RegistryView />}
        {tab === 'analysis' && (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:max-w-3xl">
              <Field label="게임 · 규칙 변형">
                {(id) => (
                  <Select
                    id={id}
                    testId="game-preset"
                    value={presetKey}
                    onChange={changePreset}
                    options={presetOptions()}
                  />
                )}
              </Field>
              <Field label="베팅">
                {(id) => (
                  <Select
                    id={id}
                    testId="game-bet"
                    value={bet.id}
                    onChange={setBetId}
                    options={model.bets.map((b) => ({ value: b.id, label: b.name.ko }))}
                  />
                )}
              </Field>
            </div>

            {model.paytable?.status === 'conflicting-sources' && (
              <div className="mb-3">
                <Notice tone="caution" title="배당표 출처 불일치">
                  {model.paytable.note?.ko} 이 모델의 수치는 공개 하우스 엣지와 일치하는 표를 기준으로 했지만,
                  실제 제공사 규칙과 다를 수 있습니다.
                </Notice>
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-3">
              <Card title={bet.name.ko} actions={<Basis confidence={confidence} />} id="bet-card" className="lg:col-span-1">
                <p className="mb-3 text-[13px] text-ink-2">{bet.description?.ko}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
                  <dt className="text-muted">
                    <Term id="house-edge" />
                  </dt>
                  <dd className="num text-right text-amber" data-testid="house-edge">
                    {pct(a.houseEdge, 3)}
                  </dd>
                  <dt className="text-muted">
                    <Term id="ev">기대값 (1단위당)</Term>
                  </dt>
                  <dd className="num text-right">{a.ev.toFixed(6)}</dd>
                  <dt className="text-muted">이길 확률</dt>
                  <dd className="num text-right">{expert ? pct(a.pWin, 4) : freq(a.pWin)}</dd>
                  <dt className="text-muted">무승부</dt>
                  <dd className="num text-right">{expert ? pct(a.pPush, 4) : freq(a.pPush)}</dd>
                  <dt className="text-muted">질 확률</dt>
                  <dd className="num text-right">{expert ? pct(a.pLoss, 4) : freq(a.pLoss)}</dd>
                  {expert && (
                    <>
                      <dt className="text-muted">
                        <Term id="variance">표준편차</Term>
                      </dt>
                      <dd className="num text-right">{a.sd.toFixed(4)}</dd>
                      <dt className="text-muted">분산</dt>
                      <dd className="num text-right">{a.variance.toFixed(4)}</dd>
                      <dt className="text-muted">결정된 베팅 기준 엣지</dt>
                      <dd className="num text-right">{pct(a.houseEdgePerResolvedBet, 3)}</dd>
                      <dt className="text-muted">모델 기대값 (유리수)</dt>
                      <dd className="num col-span-2 text-right text-[11px] break-all text-ink-2">
                        {a.evExact ? `${a.evExact.num}/${a.evExact.den}` : '—'}
                      </dd>
                    </>
                  )}
                  {bet.commission !== undefined && (
                    <>
                      <dt className="text-muted">
                        <Term id="commission" />
                      </dt>
                      <dd className="num text-right">{pct(bet.commission, 0)}</dd>
                    </>
                  )}
                </dl>
                <p className="mt-3 text-[12px] text-muted">
                  100번 걸면 평균적으로 베팅액의 약{' '}
                  <span className="num text-ink-2">{num(a.houseEdge * 100, 2)}배</span>를 잃습니다(베팅
                  1단위당 {pct(a.houseEdge, 2)}).
                </p>
              </Card>
              <ChartCard
                id="chart-payout"
                title="베팅 결과 분포 (1단위당 순손익)"
                option={dist.option}
                table={dist.table}
                confidence={confidence}
                className="lg:col-span-2"
                note="한 판의 가능한 결과와 확률입니다. 막대 높이의 가중 평균이 기대값입니다."
              />
            </div>

            <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
              <ChartCard
                id="chart-he-bets"
                title={`${preset.short.ko} — 베팅별 하우스 엣지`}
                option={heBars.option}
                table={heBars.table}
                confidence={confidence}
                height={Math.max(220, analyses.length * 22 + 40)}
              />
              <ChartCard
                id="chart-he-games"
                title="게임·변형별 하우스 엣지 (기본 베팅)"
                option={allGames.option}
                table={allGames.table}
                confidence={resultConfidence({ data: allGames.table.rows.some((row) => row.includes('자료 미검증')) ? 'unverified' : 'exact-computed' }, 'exact')}
                height={420}
                note="같은 게임이라도 규칙·배당표에 따라 하우스 엣지가 다릅니다. 노커미션 바카라는 ‘6으로 이긴 뱅커 1:2 지급’ 규칙 기준입니다."
              />
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <Card title="규칙" id="rules" dense>
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
                  {(model.rules ?? []).map((r, i) => (
                    <li key={i}>{r.ko}</li>
                  ))}
                </ul>
                <h3 className="mt-3 mb-1 text-[13px] font-semibold">가정</h3>
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
                  {model.assumptions.map((r, i) => (
                    <li key={i}>{r.ko}</li>
                  ))}
                </ul>
                <h3 className="mt-3 mb-1 text-[13px] font-semibold">한계</h3>
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
                  {(model.limitations ?? []).map((r, i) => (
                    <li key={i}>{r.ko}</li>
                  ))}
                </ul>
              </Card>
              <Card title="출처와 검증" id="sources" dense>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[13px]">
                  <dt className="text-muted">확률</dt>
                  <dd className="flex items-center gap-2">
                    <Basis confidence={confidence} /> 게임 규칙 기준 (결과 {model.outcomes.length}가지)
                  </dd>
                  <dt className="text-muted">배당표</dt>
                  <dd>{PAYTABLE_LABEL[model.paytable?.status ?? 'single-source']}</dd>
                  <dt className="text-muted">검증일</dt>
                  <dd className="num">{model.verifiedOn ?? '—'}</dd>
                  {model.provider && (
                    <>
                      <dt className="text-muted">규칙 기준</dt>
                      <dd>{model.provider}</dd>
                    </>
                  )}
                  <dt className="text-muted">모델 ID</dt>
                  <dd className="num text-[12px] break-all">{model.id}</dd>
                </dl>
                <ul className="mt-3 space-y-2 text-[12px]">
                  {model.sources.map((s) => (
                    <li key={s.url} className="rounded border border-line p-2">
                      <span className="text-ink-2">{s.title}</span>
                      <span className="block break-all text-muted">
                        {s.url} · 확인 {s.accessed}
                      </span>
                      {s.note && <span className="mt-0.5 block text-muted">{s.note}</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-muted">
                  출처 링크는 참고용 텍스트이며, 이 앱은 외부 사이트로 연결하거나 데이터를 보내지 않습니다.
                </p>
              </Card>
            </div>

            <Card title="전체 베팅 표" actions={<Basis confidence={confidence} />} id="bet-table" className="mt-3" dense>
              <DataTable
                caption="베팅별 확률과 하우스 엣지"
                testId="bets-table"
                head={
                  expert
                    ? ['베팅', '그룹', '이길 확률', '무승부', '하우스 엣지', '표준편차', '최대 배당']
                    : ['베팅', '이길 확률', '하우스 엣지']
                }
                numericCols={expert ? [2, 3, 4, 5, 6] : [1, 2]}
                rows={analyses.map(({ bet: b, a: x }) => {
                  const maxPay = Math.max(
                    ...Object.values(b.payouts).map((p) => payoutValue(p as { num: number; den: number })),
                  );
                  return expert
                    ? [
                        b.name.ko,
                        b.group ?? '',
                        pct(x.pWin, 3),
                        pct(x.pPush, 3),
                        pct(x.houseEdge, 3),
                        x.sd.toFixed(3),
                        `${+maxPay.toFixed(3)}:1`,
                      ]
                    : [b.name.ko, freq(x.pWin), pct(x.houseEdge, 2)];
                })}
              />
            </Card>

            <Card title="구조만 준비된 게임" actions={<Basis confidence={resultConfidence({ data: 'rtp-only' }, 'unavailable')} />} id="complex-games" className="mt-3" dense>
              <p className="mb-2 text-[13px] text-ink-2">
                아래 게임은 플레이어 결정이나 랜덤 배수 분포가 필요해 이번 단계에서는 데이터 구조만
                준비했습니다. 공개 RTP 하나만으로는 결과 분포(분산·꼬리)를 알 수 없으므로 수치를 만들지
                않았습니다.
              </p>
              <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
                {GAME_CATALOG.filter((g) => g.status !== 'implemented').map((g) => (
                  <li key={g.gameId} className="rounded border border-line px-2 py-1.5">
                    <span className="text-ink">{g.name.ko}</span>
                    <span className="block text-[11px] text-muted">
                      {g.engine === 'player-decision' ? '플레이어 결정형' : '랜덤 배수형'} ·{' '}
                      {g.status === 'interface-only' ? '인터페이스만' : '계획'} · PHASE {g.plannedPhase}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </TabPanel>
    </div>
  );
}
