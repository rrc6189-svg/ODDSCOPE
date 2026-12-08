/**
 * Game rule registry view (PHASE 3, STEP 1): every researched game with its verification status, provider status,
 * RTP claims, conflicts and sources. External links are references only — never invitations to play.
 */
import {
  GAME_RULE_REGISTRY,
  DEFERRED_GAMES,
  REGISTRY_SOURCES,
  REGISTRY_STATUS_RULES,
  UNREACHED_SOURCES,
  registrySource,
  type GameRuleRecord,
  type ProviderStatus,
  type RegistryStatus,
} from '@oddscope/games';
import { useMemo, useState } from 'react';
import { Card, DataTable, Disclosure, Notice, Select, StatusBadge } from './ui';

const PROVIDER_LABEL: Record<ProviderStatus, string> = {
  'official-page': 'Evolution 공식 페이지 확인',
  'official-mention': 'Evolution 공식 자료에 언급',
  unconfirmed: '제공사 미확인',
  'other-provider': '다른 제공사·일반 규칙',
};

const IMPL_LABEL: Record<GameRuleRecord['implementation'], string> = {
  implemented: '구현',
  'model-shared': '모델 공유',
  'interface-only': '인터페이스만',
  'not-implemented': '미구현',
};

const MODEL_LABEL: Record<GameRuleRecord['probabilityModel'], string> = {
  'card-combinatorial': '카드 조합(정확 계산)',
  'fixed-probability': '고정 확률',
  'player-decision': '플레이어 결정 필요',
  'random-multiplier': '무작위 배수(분포 비공개)',
  'sequential-decision': '순차 결정',
};

const STATUSES: RegistryStatus[] = [
  'VERIFIED',
  'PARTIALLY_VERIFIED',
  'SOURCE_CONFLICT',
  'INSUFFICIENT_DATA',
  'NOT_IMPLEMENTED',
];

function SourceList({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="text-muted">없음</span>;
  return (
    <ul className="space-y-1">
      {ids.map((id) => {
        const s = registrySource(id);
        return (
          <li key={id} className="text-[14px] break-words">
            {s ? (
              <>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="text-teal underline"
                >
                  {s.title}
                </a>{' '}
                <span className="text-muted">(열람 {s.accessed})</span>
              </>
            ) : (
              id
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RecordDetail({ r }: { r: GameRuleRecord }) {
  const rows: [string, React.ReactNode][] = [
    ['공식 이름 · 제공사', `${r.officialName} · ${r.provider} (${PROVIDER_LABEL[r.providerStatus]})`],
    ['버전·변형', r.version],
    ['진행 방식', r.procedure],
    ['결과 결정 방식', r.resultMechanism],
    ['확률 모델', MODEL_LABEL[r.probabilityModel]],
    ['배당', r.payouts ?? '읽은 출처에 명시 없음'],
    ['수수료', r.fees ?? '없음 또는 명시 없음'],
    ['사이드 베팅', r.sideBets ?? '없음 또는 명시 없음'],
    ['무작위 배수', r.randomMultipliers ?? '없음'],
    [
      'RTP·하우스 엣지 (출처 표기)',
      r.rtp.length
        ? r.rtp
            .map(
              (c) =>
                `${c.text}${c.appliesTo ? ` (${c.appliesTo})` : ''} — ${registrySource(c.source)?.title ?? c.source}`,
            )
            .join(' / ')
        : '공개 값 없음',
    ],
    ['가정·한계', r.assumptions.length ? r.assumptions.join(' ') : '—'],
    ['수학 검증', r.mathNote],
    [
      '구현 상태',
      `${IMPL_LABEL[r.implementation]}${r.presets.length ? ` (모델: ${r.presets.join(', ')})` : ''}${r.plannedPhase ? ` · 계획 PHASE ${r.plannedPhase}` : ''}`,
    ],
    ['확인일', r.verifiedOn],
  ];
  return (
    <div className="space-y-3">
      <dl className="grid gap-x-6 gap-y-2.5 text-[14px] leading-relaxed md:grid-cols-[200px_minmax(0,1fr)]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
      {r.conflicts.length > 0 && (
        <Notice tone="caution" title="출처 간 차이">
          <ul className="list-disc space-y-1 pl-4">
            {r.conflicts.map((c) => (
              <li key={c.topic}>
                <strong>{c.topic}</strong>: {c.detail}{' '}
                {c.affectsModel ? '(모델 수치에 영향)' : '(모델 수치에는 영향 없음)'}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-1 text-[13px] font-semibold text-ink-2">공식 출처</p>
          <SourceList ids={r.officialSources} />
        </div>
        <div>
          <p className="mb-1 text-[13px] font-semibold text-ink-2">보조·수학 참고 출처</p>
          <SourceList ids={r.secondarySources} />
        </div>
      </div>
    </div>
  );
}

export function RegistryView() {
  const [status, setStatus] = useState<'all' | RegistryStatus>('all');
  const records = useMemo(
    () => GAME_RULE_REGISTRY.filter((r) => status === 'all' || r.status === status),
    [status],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        STATUSES.map((s) => [s, GAME_RULE_REGISTRY.filter((r) => r.status === s).length]),
      ) as Record<RegistryStatus, number>,
    [],
  );
  return (
    <div className="space-y-3" data-testid="registry">
      <Notice>
        게임 규칙과 배당은 제공사 공식 페이지를 우선하고, 보조 사이트는 참고로만 썼습니다. 링크는 출처
        확인용이며 플레이·가입을 권하는 것이 아닙니다. 공개 RTP만 있고 결과 분포가 공개되지 않은 게임은
        분산·꼬리 위험을 계산하지 않습니다.
      </Notice>
      <Disclosure title="보류 게임·베팅" summary="분석에 필요한 자료" testId="deferred-games">
        <DataTable caption="보류 목록" head={['게임·베팅', '보류 사유', '필요한 자료']}
          rows={DEFERRED_GAMES.map((game) => [game.name.ko, game.reason.ko, game.requiredData.ko])} />
      </Disclosure>
      <Card title="검증 상태 기준" id="registry-status-rules" dense>
        <dl className="space-y-2 text-[14px] leading-relaxed">
          {STATUSES.map((s) => (
            <div key={s} className="flex flex-wrap items-start gap-2">
              <dt className="w-28 shrink-0">
                <StatusBadge status={s} />
              </dt>
              <dd className="min-w-0 flex-1 text-ink-2">
                {REGISTRY_STATUS_RULES[s].ko} <span className="num text-muted">({counts[s]}개)</span>
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card
        title={`게임 규칙 레지스트리 (${records.length} / ${GAME_RULE_REGISTRY.length})`}
        id="registry-table"
      >
        <div className="mb-3 max-w-xs">
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-medium text-ink-2">상태로 거르기</span>
            <Select
              id="registry-filter"
              testId="registry-filter"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'all' as const, label: '전체' },
                ...STATUSES.map((s) => ({ value: s, label: `${s} (${counts[s]})` })),
              ]}
            />
          </label>
        </div>
        <DataTable
          caption="게임별 검증 상태"
          testId="registry-rows"
          head={['게임', '제공사 확인', '확률 모델', '공개 RTP', '구현', '상태']}
          rows={records.map((r) => [
            r.nameKo,
            PROVIDER_LABEL[r.providerStatus],
            MODEL_LABEL[r.probabilityModel],
            r.rtp.length ? r.rtp.map((c) => c.text).join(', ') : '—',
            IMPL_LABEL[r.implementation],
            <StatusBadge key="s" status={r.status} />,
          ])}
        />
      </Card>
      <div className="space-y-2">
        {records.map((r) => (
          <Disclosure
            key={r.id}
            title={r.nameKo}
            summary={`${r.officialName} · ${PROVIDER_LABEL[r.providerStatus]} · ${r.status}`}
            testId={`registry-${r.id}`}
          >
            <RecordDetail r={r} />
          </Disclosure>
        ))}
      </div>
      <Disclosure
        title="조사한 출처 목록"
        summary={`열람한 페이지 ${REGISTRY_SOURCES.length}개 · 열지 못한 페이지 ${UNREACHED_SOURCES.length}개`}
        testId="registry-sources"
      >
        <div className="space-y-4">
          {(['official', 'secondary', 'math-reference'] as const).map((k) => (
            <div key={k}>
              <p className="mb-1 text-[13px] font-semibold text-ink-2">
                {{ official: '제공사 공식', secondary: '보조 (참고용)', 'math-reference': '수학 참고' }[k]}
              </p>
              <SourceList ids={REGISTRY_SOURCES.filter((s) => s.kind === k).map((s) => s.id)} />
            </div>
          ))}
          <div>
            <p className="mb-1 text-[13px] font-semibold text-ink-2">
              열지 못한 페이지 (읽은 것으로 취급하지 않음)
            </p>
            <ul className="space-y-1 text-[14px] break-words text-muted">
              {UNREACHED_SOURCES.map((u) => (
                <li key={u.url}>
                  {u.url} — {u.reason}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Disclosure>
    </div>
  );
}
