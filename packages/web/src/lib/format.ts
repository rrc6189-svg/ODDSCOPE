import type { UnitLabel } from '../state/settings';

export function money(v: number, unit: UnitLabel = '원', opts: { signed?: boolean; compact?: boolean } = {}): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  let body: string;
  if (opts.compact && abs >= 10_000) {
    if (abs >= 100_000_000) body = `${trim(abs / 100_000_000)}억`;
    else body = `${trim(abs / 10_000)}만`;
  } else body = Math.round(abs).toLocaleString('ko-KR');
  const sign = v < 0 ? '−' : opts.signed && v > 0 ? '+' : '';
  const suffix = unit === 'KRW' ? ' KRW' : unit === 'unit' ? '' : '원';
  return `${sign}${body}${suffix}`;
}

const trim = (x: number) => (x >= 100 ? Math.round(x).toLocaleString('ko-KR') : x.toFixed(x >= 10 ? 1 : 2).replace(/\.?0+$/, ''));

export function pct(p: number, digits = 1): string {
  if (!Number.isFinite(p)) return '—';
  if (p === 0) return '0%';
  if (Math.abs(p) < 0.0001) return `${(p * 100).toFixed(4)}%`;
  if (Math.abs(p) < 0.01) return `${(p * 100).toFixed(Math.max(digits, 2))}%`;
  return `${(p * 100).toFixed(digits)}%`;
}

/** Expectations may have fractional minor units even when every settlement is integral. */
export function realityMoney(value: number, signed = true): string {
  if (!Number.isFinite(value) || Number.isInteger(value)) return money(value, '원', { signed });
  const abs = Math.abs(value);
  const digits = abs < 0.0005 ? abs.toExponential(2) : abs.toLocaleString('ko-KR', { maximumFractionDigits: 3 });
  const sign = value < 0 ? '−' : signed ? '+' : '';
  return `${sign}${digits}원`;
}

export function num(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** "100번 중 약 n번" */
export function freq(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p <= 0) return '거의 없음';
  if (p >= 0.995) return '거의 항상';
  if (p >= 0.01) return `100번 중 약 ${Math.round(p * 100)}번`;
  if (p >= 0.001) return `1,000번 중 약 ${Math.round(p * 1000)}번`;
  return `10,000번 중 약 ${Math.max(1, Math.round(p * 10000))}번`;
}

export function payoutText(num: number, den: number): string {
  const v = num / den;
  if (v === -1) return '전액 손실';
  if (v === 0) return '원금 반환';
  if (v < 0) return `${Math.round(-v * 100)}% 손실`;
  return Number.isInteger(v) ? `${v}:1` : `${+v.toFixed(4)}:1`;
}

export function ms(v: number): string {
  if (v < 1000) return `${Math.round(v)}ms`;
  return `${(v / 1000).toFixed(1)}초`;
}
