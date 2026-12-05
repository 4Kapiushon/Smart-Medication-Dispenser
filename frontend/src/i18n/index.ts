import { en, type MessageKey, type Messages } from './en';

// Add a language: create tr.ts with `export const tr: Messages = { ... }` and add it here.
const languages: Record<string, { messages: Messages; locale: string }> = {
  en: { messages: en, locale: 'en-GB' },
};

const current = languages.en;

/** BCP 47 locale used for dates and numbers (en-GB: 24-hour clock, day before month). */
export const locale = current.locale;

/** Translate a key. `{name}` placeholders are replaced from `vars`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const text: string = current.messages[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export type { MessageKey };
