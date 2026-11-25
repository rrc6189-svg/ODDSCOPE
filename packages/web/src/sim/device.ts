/** Device-based resource limits for the worker pool. */
export interface DeviceProfile {
  cores: number;
  memoryGb: number | null;
  mobile: boolean;
  /** Default number of workers. */
  workers: number;
  /** Largest session count offered. */
  maxSessions: number;
  /** Sessions whose per-session values are kept (exact quantiles); beyond → reservoir sample. */
  memoryLimitSessions: number;
}

export function detectDevice(): DeviceProfile {
  const cores = Math.max(1, navigator.hardwareConcurrency || 2);
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 900);
  const lowMem = memoryGb !== null && memoryGb <= 4;
  const workers = mobile || lowMem ? Math.min(2, cores) : Math.max(1, Math.min(cores - 1, 8));
  return {
    cores,
    memoryGb,
    mobile,
    workers,
    maxSessions: mobile || lowMem ? 200_000 : 1_000_000,
    memoryLimitSessions: mobile || lowMem ? 200_000 : 1_000_000,
  };
}
