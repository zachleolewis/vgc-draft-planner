import { storageKey } from './profile.ts';
export const THEME_KEY = storageKey('vgc-draft-theme-v1');
const SPRITE_THEME_KEY = storageKey('vgc-draft-sprite-theme-v1');
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export const THEMES = [
  { id: 'retro', name: 'Retro Green', description: 'Classic green terminal.' },
  { id: 'midnight', name: 'Midnight', description: 'Dark with blue accents.' },
  { id: 'daylight', name: 'Daylight', description: 'Light with high contrast.' },
  { id: 'amethyst', name: 'Amethyst', description: 'Soft violet.' },
  { id: 'ember', name: 'Ember', description: 'Warm orange.' },
  { id: 'tidepool', name: 'Tidepool', description: 'Bright teal.' },
  { id: 'rosewood', name: 'Rosewood', description: 'Dusty rose.' },
  { id: 'honey', name: 'Honey', description: 'Amber gold.' },
  { id: 'glacier', name: 'Glacier', description: 'Frost blue.' },
  { id: 'system', name: 'System', description: 'Follows your device’s appearance.' },
] as const;

export type ThemePreference = (typeof THEMES)[number]['id'] | 'pokemon';
export type SpriteTheme = { formId: string; color: string; secondary: string; source: 'sprite' | 'type' };
const hex = (value: unknown): value is string => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);

export function readSpriteTheme(): SpriteTheme | null {
  try {
    const value = JSON.parse(localStorage.getItem(SPRITE_THEME_KEY) ?? 'null');
    return value && typeof value.formId === 'string' && value.formId.length <= 120 &&
      hex(value.color) && hex(value.secondary) && (value.source === 'sprite' || value.source === 'type') ? value : null;
  } catch { return null; }
}

export function writeSpriteTheme(value: SpriteTheme): void {
  try { localStorage.setItem(SPRITE_THEME_KEY, JSON.stringify(value)); } catch { /* Session only. */ }
}
export type ThemePalette = Exclude<ThemePreference, 'system'>;

export function normalizeTheme(value: unknown): ThemePreference {
  if (value === 'pokemon') return value;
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

export function applyTheme(value: ThemePreference, deviceDark: boolean, sprite: SpriteTheme | null = null): void {
  const root = document.documentElement;
  const palette = resolveTheme(value, deviceDark);
  root.dataset.theme = palette === 'pokemon' && !sprite ? 'midnight' : palette;
  if (palette === 'pokemon' && sprite) {
    root.style.setProperty('--palette-raw', sprite.color);
    root.style.setProperty('--palette-secondary-raw', sprite.secondary);
  } else {
    root.style.removeProperty('--palette-raw');
    root.style.removeProperty('--palette-secondary-raw');
  }
}
