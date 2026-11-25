/** Supported UI languages. Korean is the primary language; English is the second. */
export type Locale = 'ko' | 'en';

export const DEFAULT_LOCALE: Locale = 'ko';

/** Text that the UI will show. Every user-facing string in engine metadata carries both languages. */
export interface LocalizedText {
  ko: string;
  en: string;
}

export function t(text: LocalizedText, locale: Locale = DEFAULT_LOCALE): string {
  return text[locale];
}
