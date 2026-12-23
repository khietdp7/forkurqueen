import { en, type Messages } from './en';

/**
 * To add a locale: create e.g. vi.ts exporting a complete `Messages`, register it here,
 * then expose the choice in Settings. A locale is only offered once it is complete.
 */
const locales: Record<string, Messages> = { en };
export const t: Messages = locales[navigator.language.slice(0, 2)] ?? en;
