import { storageKey } from './profile.ts';
import type { BoardViewPreferences, SavedView } from '../../shared/types.ts';
import { HIGH_CONFIDENCE } from '../../shared/scoring.ts';

export const BUILTIN_VIEW_DEFS = [
  { id: 'default', name: 'Default board', description: 'Default filters, sorted by Balanced score.', patch: {} },
  { id: 'confidence', name: 'High confidence', description: 'Show only A, B, B−, and C+ confidence.', patch: { confidences: [...HIGH_CONFIDENCE] } },
  { id: 'known', name: 'Exclude Unknown', description: 'Hide Unknown-confidence options.', patch: { hideUnknown: true } },
  { id: 'budget', name: 'Budget picks', description: 'Available legal picks at 5 points or less.', patch: { availability: 'free', maxCost: '5' } },
] as const;

export type BuiltinViewId = typeof BUILTIN_VIEW_DEFS[number]['id'];
export type ViewRef = `builtin:${BuiltinViewId}` | `saved:${string}`;


export const VIEW_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
export type ViewKey = typeof VIEW_KEYS[number];
const defaults: BoardViewPreferences = { shortcuts: { '1': 'builtin:confidence', '2': 'builtin:known', '3': 'builtin:default' }, hiddenBuiltins: [] };
const STORAGE_KEY = storageKey('ctcl-md-view-preferences-v1');

export function isViewKey(key: string): key is ViewKey {
  return VIEW_KEYS.some(value => value === key);
}

export function isBuiltinViewId(value: string): value is BuiltinViewId {
  return BUILTIN_VIEW_DEFS.some(view => view.id === value);
}

function record(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

export function normalizeViewPreferences(raw: unknown, views: readonly SavedView[]): BoardViewPreferences {
  const prefs = record(raw);
  const hidden = Array.isArray(prefs?.hiddenBuiltins) ? prefs.hiddenBuiltins : [];
  const hiddenBuiltins = [...new Set(hidden.filter((id): id is string => typeof id === 'string' && isBuiltinViewId(id)))];
  const visible = new Set([
    ...BUILTIN_VIEW_DEFS.filter(view => !hiddenBuiltins.includes(view.id)).map(view => 'builtin:' + view.id),
    ...views.map(view => 'saved:' + view.name),
  ]);
  // A stored map is complete: absent slots were cleared intentionally, not inherited.
  const source = record(prefs?.shortcuts) ?? defaults.shortcuts;
  const shortcuts: BoardViewPreferences['shortcuts'] = {};
  for (const key of VIEW_KEYS) {
    const ref = source[key];
    if (typeof ref === 'string' && visible.has(ref)) shortcuts[key] = ref;
  }
  return { shortcuts, hiddenBuiltins };
}

export function loadViewPreferences(views: readonly SavedView[]): BoardViewPreferences {
  try {
    return normalizeViewPreferences(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'), views);
  } catch {
    return normalizeViewPreferences(null, views);
  }
}

export function persistViewPreferences(prefs: BoardViewPreferences): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function replaceViewShortcutRef(prefs: BoardViewPreferences, from: string, to: string | null): BoardViewPreferences {
  const shortcuts = { ...prefs.shortcuts };
  for (const key of VIEW_KEYS) {
    if (shortcuts[key] !== from) continue;
    if (to) shortcuts[key] = to;
    else delete shortcuts[key];
  }
  return { ...prefs, shortcuts };
}
