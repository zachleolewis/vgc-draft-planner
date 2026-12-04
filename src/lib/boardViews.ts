import type { FilterState, SavedView } from '../../shared/types.ts';
import { BUILTIN_VIEW_DEFS, type ViewRef } from './boardViewPreferences.ts';
export type { ViewRef } from './boardViewPreferences.ts';
import { defaultFilters, normalizeFilters } from './migrate.ts';


export interface BoardView extends SavedView {
  ref: ViewRef;
  description: string;
  builtin: boolean;
}

export const DEFAULT_VIEW_REF = 'builtin:default';

export function makeBoardViews(saved: readonly SavedView[], hidden: readonly string[] = []): BoardView[] {
  return [
    ...BUILTIN_VIEW_DEFS.filter(view => !hidden.includes(view.id)).map((view): BoardView => ({
      ref: `builtin:${view.id}`,
      name: view.name,
      filters: normalizeFilters({ ...defaultFilters(), ...view.patch }),
      description: view.description,
      builtin: true,
    })),
    ...[...new Map(saved.map(view => [view.name, view])).values()].map((view): BoardView => ({
      ref: `saved:${view.name}`,
      name: view.name,
      filters: normalizeFilters(view.filters),
      description: 'Your saved search, filters, and sort.',
      builtin: false,
    })),
  ];
}

function snapshotKey(filters: FilterState): string {
  const snapshot = normalizeFilters(filters);
  for (const key of ['roles', 'types', 'confidences'] as const) {
    snapshot[key] = [...new Set(snapshot[key])].sort();
  }
  return JSON.stringify(snapshot);
}

export function sameViewFilters(a: FilterState, b: FilterState): boolean {
  return snapshotKey(a) === snapshotKey(b);
}

export type ViewEdit =
  | { type: 'create'; name: string; filters: FilterState }
  | { type: 'update'; name: string; filters: FilterState }
  | { type: 'rename'; name: string; nextName: string }
  | { type: 'delete'; name: string };

export type ViewEditResult = { views: SavedView[]; name?: string } | { error: string };

export const VIEW_NAME_LIMIT = 60;

export function editBoardViews(views: readonly SavedView[], edit: ViewEdit): ViewEditResult {
  const target = views.findIndex(view => view.name === edit.name);
  if (edit.type !== 'create' && target < 0) return { error: 'This view no longer exists.' };
  if (edit.type === 'delete') return { views: views.filter(view => view.name !== edit.name) };
  if (edit.type === 'update') return {
    views: views.map((view, index) => index === target ? { ...view, filters: normalizeFilters(edit.filters) } : view),
    name: edit.name,
  };

  const name = (edit.type === 'rename' ? edit.nextName : edit.name).trim();
  if (!name || name.length > VIEW_NAME_LIMIT) return { error: `Use a view name between 1 and ${VIEW_NAME_LIMIT} characters.` };
  const folded = name.toLocaleLowerCase();
  const unchanged = edit.type === 'rename' && name === views[target]?.name;
  if (!unchanged && (BUILTIN_VIEW_DEFS.some(view => view.name.toLocaleLowerCase() === folded) ||
    views.some((view, index) => (edit.type !== 'rename' || index !== target) && view.name.trim().toLocaleLowerCase() === folded))
  ) return { error: 'A view with that name already exists.' };

  if (edit.type === 'create') return {
    views: [...views, { name, filters: normalizeFilters(edit.filters) }],
    name,
  };
  return { views: views.map((view, index) => index === target ? { ...view, name } : view), name };
}
