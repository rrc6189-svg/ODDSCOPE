import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useT, type StringKey } from '../lib/i18n';
import { useRun } from '../state/run';
import { useSettings } from '../state/settings';
import { Button, Segmented } from './ui';

const NAV: { to: string; key: StringKey; icon: string }[] = [
  { to: '/', key: 'overview', icon: 'M3 10.5 10 4l7 6.5V17a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1z' },
  { to: '/games', key: 'gameLab', icon: 'M4 4h12v12H4zM7.5 7.5h.01M12.5 12.5h.01M12.5 7.5h.01M7.5 12.5h.01' },
  { to: '/strategies', key: 'strategyLab', icon: 'M3 15l4-5 3 3 6-8M13 5h3v3' },
  {
    to: '/simulation',
    key: 'simulationLab',
    icon: 'M5 3h10M7 3v5l-4 8a1 1 0 0 0 .9 1.5h12.2A1 1 0 0 0 17 16l-4-8V3',
  },
  { to: '/risk', key: 'riskLab', icon: 'M10 3 2.5 16.5h15zM10 8v4M10 14.5h.01' },
  {
    to: '/learn',
    key: 'learn',
    icon: 'M10 3 2 7l8 4 8-4zM5 8.5V13c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V8.5M18 7v5',
  },
  {
    to: '/reality',
    key: 'reality',
    icon: 'M3 3v14h14M5 13l4-4 3 2 5-6',
  },
  {
    to: '/knowledge',
    key: 'knowledge',
    icon: 'M3 4.5A1.5 1.5 0 0 1 4.5 3H10v14H4.5A1.5 1.5 0 0 1 3 15.5zM17 4.5A1.5 1.5 0 0 0 15.5 3H10v14h5.5a1.5 1.5 0 0 0 1.5-1.5z',
  },
  {
    to: '/settings',
    key: 'settings',
    icon: 'M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4',
  },
];

function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

function Logo() {
  return (
    <span className="flex items-center gap-2 text-ink">
      <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" stroke="#2dd4bf" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="4.5" stroke="#f5b83d" strokeWidth="1.4" />
        <path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="#9aa8bf" strokeWidth="1.2" />
      </svg>
      <span className="num text-[15px] font-semibold tracking-[0.12em]">ODDSCOPE</span>
    </span>
  );
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT();
  return (
    <ul className="flex flex-col gap-0.5">
      {NAV.map((n) => (
        <li key={n.to}>
          <NavLink
            to={n.to}
            end={n.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex min-h-10 items-center gap-3 rounded-md px-3 text-[14px] transition-colors ${isActive ? 'bg-surface-3 font-medium text-teal' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`
            }
          >
            <Icon d={n.icon} />
            {t(n.key)}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function RunIndicator() {
  const status = useRun((s) => s.status);
  const done = useRun((s) => s.done);
  const total = useRun((s) => s.total);
  if (status !== 'running') return null;
  return (
    <NavLink
      to="/simulation"
      className="num flex items-center gap-2 rounded-md border border-teal/40 px-2 py-1 text-[12px] text-teal"
      aria-live="polite"
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal" aria-hidden />
      실행 중 {total ? Math.floor((done / total) * 100) : 0}%
    </NavLink>
  );
}

function ModeSwitch() {
  const t = useT();
  const mode = useSettings((s) => s.mode);
  const set = useSettings((s) => s.set);
  return (
    <Segmented
      label={t('mode')}
      value={mode}
      testId="mode-switch"
      options={[
        { value: 'beginner', label: t('beginner') },
        { value: 'expert', label: t('expert') },
      ]}
      onChange={(v) => set('mode', v)}
    />
  );
}

export function AdultGate() {
  const ack = useSettings((s) => s.adultAck);
  const loaded = useSettings((s) => s.loaded);
  const set = useSettings((s) => s.set);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (loaded && !ack) btn.current?.focus();
  }, [loaded, ack]);
  if (!loaded || ack) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gate-h"
      data-testid="adult-gate"
    >
      <div className="w-full max-w-md rounded-lg border border-line-strong bg-surface p-5">
        <h2 id="gate-h" className="text-lg font-semibold text-ink">
          이용 전 확인해 주세요
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-2">
          <li>
            ODDSCOPE는 확률·통계 교육과 위험 분석을 위한{' '}
            <strong className="text-ink">가상 시뮬레이션 도구</strong>입니다. 실제 베팅이나 카지노와 연결되지
            않습니다.
          </li>
          <li>
            승패를 예측하지 않으며, 어떤 전략도 수익을 보장하지 않습니다. 카지노 게임의 기대값은 항상
            음수입니다.
          </li>
          <li>만 19세 이상 성인을 대상으로 합니다.</li>
          <li>
            도박 문제 상담: 한국도박문제예방치유원 <strong className="num text-ink">1336</strong> (24시간,
            무료)
          </li>
        </ul>
        <div className="mt-5 flex justify-end">
          <button
            ref={btn}
            type="button"
            data-testid="adult-ack"
            onClick={() => set('adultAck', true)}
            className="min-h-10 cursor-pointer rounded-md bg-teal px-4 text-sm font-semibold text-bg hover:bg-[#5ee3d2]"
          >
            만 19세 이상이며 내용을 이해했습니다
          </button>
        </div>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    setOpen(false);
    // Move focus to the new page on navigation (not on the initial load, so the skip link stays first).
    if (firstRender.current) firstRender.current = false;
    else main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 rounded bg-teal px-3 py-2 text-bg">
        본문으로 건너뛰기
      </a>
      <aside
        className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-surface lg:flex"
        aria-label="주 메뉴"
      >
        <div className="px-4 pt-4 pb-5">
          <Logo />
          <p className="mt-1 text-[11px] text-muted">Mathematical Observatory</p>
        </div>
        <nav className="flex-1 px-2">
          <NavItems />
        </nav>
        <div className="border-t border-line p-3 text-[11px] leading-snug text-muted">
          {t('virtual')}
          <br />
          도박 문제 상담 <span className="num text-ink-2">1336</span>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center gap-2 border-b border-line bg-bg/95 px-3 py-2 backdrop-blur sm:px-5">
          <button
            type="button"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-line-strong text-ink lg:hidden"
            aria-label={t('menu')}
            aria-expanded={open}
            aria-controls="mobile-nav"
            data-testid="menu-button"
            onClick={() => setOpen(!open)}
          >
            <Icon d={open ? 'M5 5l10 10M15 5 5 15' : 'M3 6h14M3 10h14M3 14h14'} />
          </button>
          <span className="lg:hidden">
            <Logo />
          </span>
          <span className="hidden rounded border border-amber/40 px-2 py-0.5 text-[11px] text-amber sm:inline">
            {t('virtual')}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <RunIndicator />
            <ModeSwitch />
          </div>
        </header>
        {open && (
          <nav
            id="mobile-nav"
            aria-label="주 메뉴"
            className="border-b border-line bg-surface px-2 py-2 lg:hidden"
            data-testid="mobile-nav"
          >
            <NavItems onNavigate={() => setOpen(false)} />
          </nav>
        )}

        <main
          id="main"
          ref={main}
          tabIndex={-1}
          className="min-w-0 flex-1 px-3 py-4 outline-none sm:px-5 lg:px-6"
        >
          {children}
        </main>

        <footer
          className="border-t border-line px-3 py-3 text-[12px] leading-relaxed text-muted sm:px-5"
          data-testid="footer"
        >
          ODDSCOPE는 확률·통계 학습과 위험 분석을 위한 가상 시뮬레이션입니다. 실제 베팅·카지노 연결·결과 예측
          기능이 없으며, 어떤 전략도 수익을 보장하지 않습니다. 만 19세 이상. 도박 문제로 어려움이 있다면
          한국도박문제예방치유원 <strong className="num text-ink-2">1336</strong>(24시간 무료)에 연락하세요.
          모든 데이터는 이 기기에만 저장됩니다.
        </footer>
      </div>
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div className="flex h-full items-center justify-center text-muted" role="status">
      불러오는 중…
    </div>
  );
}

export { Button };
