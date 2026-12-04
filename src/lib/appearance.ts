import { storageKey } from './profile.ts';
export const THEME_KEY = storageKey('vgc-draft-theme-v1');
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export const THEMES = [
  { id: 'retro', name: 'Retro Green', description: 'Classic green terminal.' },
  { id: 'midnight', name: 'Midnight', description: 'Dark with blue accents.' },
  { id: 'daylight', name: 'Daylight', description: 'Light with high contrast.' },
  { id: 'system', name: 'System', description: 'Follows your device’s appearance.' },
] as const;

export type ThemePreference = (typeof THEMES)[number]['id'];
export type ThemePalette = Exclude<ThemePreference, 'system'>;

export function normalizeTheme(value: unknown): ThemePreference {
  return THEMES.find(theme => theme.id === value)?.id ?? 'retro';
}

export function resolveTheme(value: ThemePreference, deviceDark: boolean): ThemePalette {
  return value === 'system' ? deviceDark ? 'midnight' : 'daylight' : value;
}

export function readTheme(): ThemePreference {
  try { return normalizeTheme(localStorage.getItem(THEME_KEY)); }
  catch { return 'retro'; }
}

export function writeTheme(value: ThemePreference): void {
  try { localStorage.setItem(THEME_KEY, value); } catch { /* Changes still work for this session. */ }
}

export function applyTheme(value: ThemePreference, deviceDark: boolean): void {
  document.documentElement.dataset.theme = resolveTheme(value, deviceDark);
}
