import { storageKey } from './profile.ts';
import { leagueScopedKey } from './leagueStorage.ts';

export const EVENT_KINDS = ['Move', 'Switch', 'HP', 'Item', 'Ability', 'KO', 'Field', 'Note'] as const;
export const EVENT_LIMIT = 500;
export type EventKind = typeof EVENT_KINDS[number];
export type MatchOutcome = 'Win' | 'Loss' | 'Draw';
export type FieldSlots = [string, string, string, string];

export interface MatchEvent {
  id: string;
  turn: number;
  kind: EventKind;
  slot: number | null;
  actor: string;
  value: string;
  target: string;
  detail: string;
}

export interface NotebookGame {
  picked: string[];
  leads: FieldSlots;
  turn: number;
  events: MatchEvent[];
  outcome: MatchOutcome | null;
}

export interface NotebookData {
  deadline: string;
  teamPaste: string;
  names: string[];
  picked: string[];
  opponentPreview: string[];
  games: NotebookGame[];
}

export const blankNotebook = (): NotebookData => ({
  deadline: '', teamPaste: '', names: [], picked: [], opponentPreview: [], games: [],
});

export function notebookKey(leagueId: string, matchId: string): string {
  return leagueScopedKey(storageKey('vgc-match-notebook-v1'), leagueId) + ':fixture:' + matchId;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isStringList = (value: unknown, limit: number): value is string[] =>
  Array.isArray(value) && value.length <= limit && value.every(s => typeof s === 'string' && s.length <= 100);
const isEvent = (e: unknown): e is MatchEvent =>
  isRecord(e) && typeof e.id === 'string' && Number.isSafeInteger(e.turn) &&
  EVENT_KINDS.includes(e.kind as EventKind) && (e.slot === null || [0, 1, 2, 3].includes(e.slot as number)) &&
  [e.actor, e.value, e.target, e.detail].every(s => typeof s === 'string' && s.length <= 512);

function isGame(g: unknown): g is NotebookGame {
  return isRecord(g) && isStringList(g.picked, 4) && isStringList(g.leads, 4) && g.leads.length === 4 &&
    Number.isSafeInteger(g.turn) && Array.isArray(g.events) && g.events.length <= EVENT_LIMIT &&
    g.events.every(isEvent) && [null, 'Win', 'Loss', 'Draw'].includes(g.outcome as MatchOutcome | null);
}

export function readNotebook(raw: string | null): NotebookData {
  if (raw === null) return blankNotebook();
  const v: unknown = JSON.parse(raw);
  if (!isRecord(v) || !isStringList(v.names, 6) || !isStringList(v.picked, 4) || !isStringList(v.opponentPreview, 6) ||
      typeof v.deadline !== 'string' || typeof v.teamPaste !== 'string' || v.teamPaste.length > 12000 ||
      !Array.isArray(v.games) || v.games.length > 3 || !v.games.every(isGame))
    throw new Error('This notebook could not be read.');
  return v as unknown as NotebookData;
}

export function fieldSlots(game: NotebookGame, until = game.events.length): FieldSlots {
  const active: FieldSlots = [...game.leads];
  for (let index = 0; index < until; index++) {
    const e = game.events[index];
    if (e.slot === null) continue;
    if (e.kind === 'Switch') active[e.slot] = e.value;
    if (e.kind === 'KO') active[e.slot] = '';
  }
  return active;
}

export function completeSeries(games: readonly NotebookGame[]): boolean {
  return ['Win', 'Loss'].some(result => games.filter(g => g.outcome === result).length >= 2) ||
    (games.length === 3 && games.every(g => g.outcome !== null));
}

export function validPicks(picks: readonly string[], names: readonly string[]): boolean {
  return names.length === 6 && picks.length === 4 && new Set(picks).size === 4 && picks.every(name => names.includes(name));
}

export function factsForPrep(games: readonly NotebookGame[]): string[] {
  const facts = new Set<string>();
  for (const g of games) {
    if (!g.outcome) continue;
    for (const name of g.leads.slice(0, 2)) if (name) facts.add(name + ' led');
    for (const e of g.events) {
      if (e.slot === null || e.slot > 1) continue;
      if (e.kind === 'Switch') facts.add(e.value + ' appeared');
      else if (e.actor && (e.kind === 'Move' || e.kind === 'Item' || e.kind === 'Ability')) {
        facts.add(e.actor + ' · ' + e.kind + ' · ' + e.value);
      }
    }
  }
  return [...facts];
}

export function hpPercent(value: string | undefined): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  const percent = /^~?(\d{1,3}(?:\.\d+)?)%$/.exec(raw);
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(raw);
  const ratio = percent ? Number(percent[1]) : fraction ? 100 * Number(fraction[1]) / Number(fraction[2]) : NaN;
  return Number.isFinite(ratio) && ratio >= 0 && ratio <= 100 ? ratio : null;
}

export function canMoveMatchEvent(events: readonly MatchEvent[], index: number, direction: -1 | 1): boolean {
  const event = events[index];
  const other = events[index + direction];
  if (!event || !other || event.turn !== other.turn) return false;
  const changesSlot = (entry: MatchEvent) => entry.kind === 'Switch' || entry.kind === 'KO';
  return event.slot === null || event.slot !== other.slot || !(changesSlot(event) || changesSlot(other));
}

export function moveMatchEvent(events: readonly MatchEvent[], index: number, direction: -1 | 1): MatchEvent[] | null {
  if (!canMoveMatchEvent(events, index, direction)) return null;
  const target = index + direction;
  const copy = [...events];
  [copy[target], copy[index]] = [copy[index], copy[target]];
  return copy;
}
