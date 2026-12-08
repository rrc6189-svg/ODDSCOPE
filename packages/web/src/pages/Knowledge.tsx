import { GLOSSARY, KNOWLEDGE } from '@oddscope/content';
import { MODEL_PRESETS, buildModel } from '@oddscope/games';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Notice, PageHeader } from '../components/ui';
import { useSettings } from '../state/settings';

export function Knowledge() {
  const locale = useSettings((s) => s.locale);
  const [q, setQ] = useState('');
  const [params] = useSearchParams();
  // Deep link from other pages: /knowledge?a=<article id> scrolls to that article.
  useEffect(() => {
    const a = params.get('a');
    if (a) document.getElementById(`k-${a}`)?.scrollIntoView({ block: 'start' });
  }, [params]);
  const games = useMemo(() => {
    const seen = new Set<string>();
    return MODEL_PRESETS.filter((p) => (seen.has(p.gameId) ? false : (seen.add(p.gameId), true))).map((p) => buildModel(p.spec));
  }, []);
  const terms = GLOSSARY.filter((g) => !q || `${g.term} ${g.en} ${g.definition}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="지식" lead="기대값, 하우스 엣지, 도박사의 오류, 큰 수의 법칙 등 결과를 해석하는 데 필요한 개념을 정리했습니다." />
      {locale === 'en' && (
        <div className="mb-3">
          <Notice>Long-form content is in Korean in this version; English translations are planned.</Notice>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3">
          <nav aria-label="문서 목차" className="flex flex-wrap gap-1.5">
            {KNOWLEDGE.map((a) => (
              <a key={a.id} href={`#k-${a.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`k-${a.id}`)?.scrollIntoView({ block: 'start' }); }} className="rounded border border-line px-2 py-1 text-[12px] text-ink-2 hover:border-teal hover:text-teal">
                {a.title.ko}
              </a>
            ))}
          </nav>
          {KNOWLEDGE.map((a) => (
            <Card key={a.id} id={`k-${a.id}`} title={a.title.ko} dense>
              <p className="mb-2 text-[14px] font-medium text-ink">{a.summary}</p>
              <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-ink-2">
                {a.body.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              {a.example && <p className="mt-2 rounded border border-line bg-surface-2 p-2 text-[13px] text-ink-2"><strong className="text-teal">예시 </strong>{a.example}</p>}
              {['expected-value', 'gamblers-fallacy', 'law-of-large-numbers'].includes(a.id) && (
                <Link to="/reality" className="mt-2 inline-block text-sm text-teal underline">리얼리티 랩에서 실험하기</Link>
              )}
            </Card>
          ))}
          <Card title="게임 규칙 요약" id="k-games" dense>
            <div className="space-y-3">
              {games.map((m) => (
                <div key={m.gameId}>
                  <h3 className="text-[14px] font-semibold text-ink">{m.name.ko}</h3>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] text-ink-2">
                    {(m.rules ?? []).map((r, i) => (
                      <li key={i}>{r.ko}</li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="text-[12px] text-muted">
                변형별 확률·배당·출처는 <Link to="/games" className="text-teal underline">게임 랩</Link>, 전략 원리는 <Link to="/strategies" className="text-teal underline">전략 랩</Link>에 있습니다.
              </p>
            </div>
          </Card>
        </div>
        <aside>
          <Card title="용어집" id="glossary" dense>
            <label className="mb-2 block text-[12px] text-muted">
              용어 검색
              <input value={q} onChange={(e) => setQ(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line-strong bg-bg px-3 text-[14px] text-ink" />
            </label>
            <dl className="space-y-2" data-testid="glossary">
              {terms.map((g) => (
                <div key={g.id}>
                  <dt className="text-[13px] font-semibold text-ink">
                    {g.term} <span className="font-normal text-muted">· {g.en}</span>
                  </dt>
                  <dd className="text-[13px] text-ink-2">{g.definition}</dd>
                </div>
              ))}
              {terms.length === 0 && <p className="text-[13px] text-muted">검색 결과가 없습니다.</p>}
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}
