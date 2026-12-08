import { create } from 'zustand';
import { kvGet, kvSet } from './db';

export type Mode = 'beginner' | 'expert';
export type Theme = 'observatory' | 'contrast';
export type UnitLabel = '원' | 'KRW' | 'unit';

export interface Settings {
  locale: 'ko' | 'en';
  mode: Mode;
  theme: Theme;
  unit: UnitLabel;
  /** Default Monte Carlo sessions. */
  sessions: number;
  /** 0 = automatic (device-based). */
  workers: number;
  /** Seed policy: fixed seed (reproducible) or new random seed each run. */
  seedPolicy: 'fixed' | 'random';
  reducedMotion: boolean;
  /** 19+ notice acknowledged. */
  adultAck: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  locale: 'ko',
  mode: 'beginner',
  theme: 'observatory',
  unit: '원',
  sessions: 20_000,
  workers: 0,
  seedPolicy: 'fixed',
  reducedMotion: false,
  adultAck: false,
};

interface SettingsState extends Settings {
  loaded: boolean;
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
  reset(): void;
  load(): Promise<void>;
}

const KEY = 'settings.v1';
let revision = 0;
let hydration: Promise<void> | undefined;

export const useSettings = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  set(key, value) {
    revision++;
    set({ [key]: value } as Partial<SettingsState>);
    return kvSet(KEY, pick(get()));
  },
  reset() {
    revision++;
    set({ ...DEFAULT_SETTINGS, adultAck: get().adultAck });
    void kvSet(KEY, pick(get()));
  },
  load() {
    if (hydration) return hydration;
    const startedAt = revision;
    hydration = kvGet<Partial<Settings>>(KEY).then((saved) => {
      if (revision === startedAt) set({ ...DEFAULT_SETTINGS, ...(saved ?? {}) });
      set({ loaded: true });
    });
    return hydration;
  },
}));

function pick(s: Settings): Settings {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = (s as unknown as Record<string, unknown>)[k];
  return out as unknown as Settings;
}
