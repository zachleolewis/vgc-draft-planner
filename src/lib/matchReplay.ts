import { EVENT_LIMIT } from './matchNotebook.ts';
import type { FieldSlots, MatchEvent, MatchOutcome, NotebookGame } from './matchNotebook.ts';

interface ReplayFile { name: string; text: string }
interface ReplaySource { id: string; name: string; rows: string[][] }
interface ParsedGame {
  game: NotebookGame;
  names: string[];
  opponentPreview: string[];
  opponent: string;
  timestamp: number;
}

export interface MatchReplayImport {
  games: NotebookGame[];
  names: string[];
  opponentPreview: string[];
  opponent: string;
  replayIds: string[];
}

export const REPLAY_FILE_LIMIT = 8;
export const REPLAY_BYTE_LIMIT = 2_000_000;
const toID = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const species = (details: string) => details.split(',')[0].trim();

function fingerprint(text: string) {
  let hash = 2166136261;
  for (const character of text) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return 'log-' + (hash >>> 0).toString(16);
}

function sourceFile({ name, text }: ReplayFile): ReplaySource {
  if (text.length > REPLAY_BYTE_LIMIT) throw new Error(`${name} is too large to import.`);
  const normalized = text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').trim();
  let content = normalized;
  let id: string | undefined;
  if (!normalized.startsWith('|')) {
    const data = [...normalized.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(match =>
      /\bclass\s*=\s*["']battle-log-data["']/i.test(match[1]) && /\btype\s*=\s*["']text\/plain["']/i.test(match[1]));
    if (data.length !== 1) throw new Error(`${name} is not a downloaded Showdown replay or battle log.`);
    content = data[0][2].replaceAll('\\/', '/').trim();
    id = [...normalized.matchAll(/<input\b([^>]*)>/gi)]
      .find(match => /\bname\s*=\s*["']replayid["']/i.test(match[1]))?.[1]
      .match(/\bvalue\s*=\s*["']([a-z0-9-]{1,160})["']/i)?.[1];
  }
  const lines = content.split('\n');
  const rows: string[][] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.startsWith('|')) continue;
    if (/^\|split\|p[12]$/.test(line)) {
      // Only the second message is public for split events.
      index += 1;
      continue;
    }
    rows.push(line.slice(1).split('|'));
  }
  return { id: id ?? fingerprint(content), name, rows };
}

function seriesGames(source: ReplaySource): [number, string][] {
  return source.rows.flatMap(([kind, label, html]) => {
    const number = label?.match(/^game([1-3])$/);
    const room = html?.match(/\bhref\s*=\s*["']\/battle-([a-z0-9-]+)["']/i);
    return kind === 'uhtml' && number && room ? [[Number(number[1]), room[1]]] : [];
  });
}

const visibleChange: Record<string, string> = {
  '-start': 'Started', '-end': 'Ended', '-activate': 'Activated', '-singleturn': 'Active this turn',
  '-fail': 'Failed', '-miss': 'Missed', '-immune': 'Immune', '-crit': 'Critical hit', cant: 'Could not move',
};
const statNames: Record<string, string> = {
  atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed',
  accuracy: 'Accuracy', evasion: 'Evasion',
};
const statuses: Record<string, string> = {
  brn: 'Burn', slp: 'Sleep', par: 'Paralysis', frz: 'Freeze', psn: 'Poison', tox: 'Bad poison',
};
const summarize = (parts: string[]) => parts.filter(Boolean)
  .map(part => part.replace(/^\[from\] /, '').replace(/^\[of\] /, 'by ')).join(', ');

function hp(raw: string) {
  const [number, status = ''] = raw.split(' ');
  const percent = number.match(/^(\d+)\/100[ryg]?$/);
  return { value: number === '0' ? '0%' : percent ? percent[1] + '%' : number, status };
}

function parseGame(source: ReplaySource, user: string): ParsedGame {
  const { rows, id, name } = source;
  const error = (message: string) => new Error(`${name}: ${message}`);
  if (!rows.some(([kind, type]) => kind === 'gametype' && type === 'doubles')) {
    throw error('only completed doubles battles can be imported.');
  }
  const participants = new Map(rows.filter(([kind, slot, player]) => kind === 'player' && /^p[12]$/.test(slot) && player)
    .map(([, slot, player]) => [slot, player]));
  const own = [...participants].find(([, player]) => toID(player) === user)?.[0];
  if (!own || participants.size !== 2) throw error('your username must match one of the battlers.');
  const other = own === 'p1' ? 'p2' : 'p1';
  const opponent = participants.get(other)!;
  const expectedSlots = [other + 'a', other + 'b', own + 'a', own + 'b'];
  const preview = (player: string) => rows.filter(([command, key, details]) => command === 'poke' && key === player && details)
    .map(([, , details]) => species(details));
  const names = preview(own);
  const opponentPreview = preview(other);
  if (names.length > 6 || opponentPreview.length > 6 || [...names, ...opponentPreview].some(mon => mon.length > 100)) {
    throw error('team preview does not fit this notebook.');
  }

  const active: FieldSlots = ['', '', '', ''];
  const leads: FieldSlots = [...active];
  const picked = new Set<string>();
  const events: MatchEvent[] = [];
  const visibleOrbUsers = new Set<string>();
  let turn = 0;
  let timestamp = 0;
  let outcome: MatchOutcome | null = null;
  const slotOf = (ref: string) => expectedSlots.indexOf(ref.split(':')[0]);
  const nameOf = (ref: string) => active[slotOf(ref)] || ref.split(': ')[1] || '';
  const add = (kind: MatchEvent['kind'], value: string, ref = '', target = '', detail = '', actor = nameOf(ref)) => {
    if (!value) return;
    const slot = slotOf(ref);
    events.push({ id: `${id}-${events.length + 1}`, turn, kind, slot: slot < 0 ? null : slot,
      actor: actor.slice(0, 512), value: value.slice(0, 512), target: target.slice(0, 512), detail: detail.slice(0, 512) });
    if (events.length > EVENT_LIMIT) throw error(`the battle exceeds the notebook's ${EVENT_LIMIT}-event limit.`);
  };

  for (const [command, a = '', b = '', c = '', ...rest] of rows) {
    const slot = slotOf(a);
    if (command === 't:' && !timestamp) timestamp = Number(a) || 0;
    if (command === 'turn') {
      const next = Number(a);
      if (!Number.isSafeInteger(next) || next !== turn + 1) throw error('incomplete or out-of-order turns.');
      turn = next;
    } else if (command === 'win' || command === 'tie') {
      if (command === 'win' && ![user, toID(opponent)].includes(toID(a))) throw error('invalid battle winner.');
      outcome = command === 'tie' ? 'Draw' : toID(a) === user ? 'Win' : 'Loss';
      break;
    } else if ((command === 'switch' || command === 'drag') && slot >= 0 && b && c) {
      const entering = species(b);
      if (entering.length > 100) throw error('an invalid Pokemon name was supplied.');
      if (slot >= 2 && !picked.has(entering)) {
        const base = names.find(mon => entering === mon || entering.startsWith(mon + '-Mega') || entering === mon + '-Primal');
        picked.add(base ?? entering);
      }
      if (turn === 0) leads[slot] = entering;
      else add('Switch', entering, a, '', command === 'drag' ? 'Forced switch' : '', active[slot]);
      active[slot] = entering;
      const current = hp(c);
      add('HP', current.value, a, '', ['On entry', current.status].filter(Boolean).join(', '));
    } else if ((command === 'detailschange' || command === '-formechange' || command === 'replace') && slot >= 0 && b) {
      const form = species(b);
      if (form === active[slot]) continue;
      add('Switch', form, a, '', command === 'replace' ? 'Identity revealed' : 'Form change');
      active[slot] = form;
    } else if (command === 'move' && slot >= 0) {
      const spread = rest.find(flag => flag.startsWith('[spread] '));
      const target = spread ? spread.slice(9).split(',').map(nameOf).filter(Boolean).join(', ') : nameOf(c);
      add('Move', b, a, target, summarize(rest.filter(flag => flag !== spread)));
    } else if (command === 'faint' && slot >= 0) {
      add('KO', 'Fainted', a);
      active[slot] = '';
    } else if ((command === '-damage' || command === '-heal') && slot >= 0) {
      const current = hp(b);
      const notes = [command === '-damage' ? 'Damage' : 'Recovery', summarize([c, ...rest]), current.status];
      add('HP', current.value, a, '', notes.filter(Boolean).join(', '));
      const key = `${a.slice(0, 2)}:${nameOf(a)}`;
      if (command === '-damage' && [c, ...rest].includes('[from] item: Life Orb') && !visibleOrbUsers.has(key)) {
        add('Item', 'Life Orb', a, '', 'Revealed by recoil');
        visibleOrbUsers.add(key);
      }
    } else if (command === '-mega' || command === '-item' || command === '-enditem' || command === '-ability') {
      const detail = command === '-mega' ? 'Mega Evolution' : summarize([c, ...rest]);
      const label = command === '-enditem' ? ['Consumed or removed', detail].filter(Boolean).join(', ') : detail;
      if (slot >= 0) add(command === '-ability' ? 'Ability' : 'Item', command === '-mega' ? c : b, a, '', label);
    } else if (['-weather', '-fieldstart', '-fieldend', '-sidestart', '-sideend'].includes(command)) {
      const flags = [b, c, ...rest];
      if (flags.includes('[upkeep]')) continue;
      const from = flags.find(flag => flag.startsWith('[from] ability: '));
      const ref = flags.find(flag => flag.startsWith('[of] '))?.slice(5);
      if (from && ref) add('Ability', from.slice(16), ref);
      const value = (command.startsWith('-side') ? b : a).replace(/^move: /, '');
      const direction = value === 'none' || command.endsWith('end') ? 'Ended' : 'Started';
      add('Field', value === 'none' ? 'Weather' : value, ref, '', command.startsWith('-side') ? `${direction}, ${a}` : direction);
    } else if ((command === '-boost' || command === '-unboost') && slot >= 0 && b && c) {
      add('Note', `${statNames[b] ?? b} ${command === '-boost' ? '+' : '-'}${c}`, a, '', summarize(rest));
    } else if ((command === '-status' || command === '-curestatus') && slot >= 0 && b) {
      add('Note', statuses[b] ?? b, a, '', command === '-status' ? 'Applied' : 'Cleared');
    } else if (slot >= 0 && Object.hasOwn(visibleChange, command)) {
      add('Note', visibleChange[command], a, '', summarize([b, c, ...rest]));
    }
  }

  if (!outcome || turn === 0 || !leads.every(Boolean) || picked.size > 4) {
    throw error('incomplete battle or unsupported team size.');
  }
  return { game: { leads, picked: [...picked], turn, events, outcome }, names, opponentPreview, opponent, timestamp };
}

const samePreview = (a: string[], b: string[]) => !a.length || !b.length || [...a].sort().join('|') === [...b].sort().join('|');

export function parseMatchReplays(files: readonly ReplayFile[], username: string): MatchReplayImport {
  const user = toID(username);
  if (!user) throw new Error('Enter your Showdown username.');
  if (files.length === 0 || files.length > REPLAY_FILE_LIMIT) throw new Error(`Choose 1 to ${REPLAY_FILE_LIMIT} replay files.`);
  const order = new Map<string, number>();
  const battles = new Map<string, { id: string; parsed: ParsedGame; signature: string }>();
  for (const file of files) {
    const source = sourceFile(file);
    const games = seriesGames(source);
    if (games.length && !source.rows.some(([kind]) => kind === 'gametype')) {
      for (const [number, id] of games) {
        if ((order.has(id) && order.get(id) !== number) || [...order].some(([key, position]) => key !== id && position === number)) {
          throw new Error('The series summaries disagree about game order. Choose files from one series.');
        }
        order.set(id, number);
      }
      continue;
    }
    const parsed = parseGame(source, user);
    const signature = JSON.stringify([parsed.opponent, parsed.names, parsed.opponentPreview,
      parsed.timestamp, parsed.game.outcome, parsed.game.events.map(event => [
        event.turn, event.kind, event.slot, event.actor, event.value, event.target, event.detail,
      ])]);
    if (battles.has(source.id)) continue;
    const duplicate = [...battles.values()].find(battle => battle.signature === signature &&
      (source.id.startsWith('log-') || battle.id.startsWith('log-')));
    if (duplicate) {
      if (source.id.startsWith('log-')) continue;
      battles.delete(duplicate.id);
    }
    if (parsed.game.events.length >= EVENT_LIMIT) throw new Error(`${source.name}: no room for the replay reference in the notebook.`);
    parsed.game.events.unshift({ id: `${source.id}-source`, turn: 0, kind: 'Note', slot: null, actor: '',
      target: '', value: 'Imported Showdown replay', detail: (source.id.startsWith('log-') ? source.name : source.id).slice(0, 512) });
    battles.set(source.id, { id: source.id, parsed, signature });
  }
  const sorted = [...battles.values()].sort((a, b) => {
    const orderA = order.get(a.id);
    const orderB = order.get(b.id);
    if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
    return a.parsed.timestamp - b.parsed.timestamp || a.id.localeCompare(b.id, 'en', { numeric: true });
  });
  if (!sorted.length) throw new Error('Choose the individual game replays. The series summary has no turn-by-turn log.');
  if ([...order.keys()].some(id => !battles.has(id))) {
    throw new Error('A game from the series summary is missing. Add all individual Showdown game replays, or select just the games you want to import without the summary.');
  }
  if (order.size && sorted.some(battle => !order.has(battle.id))) {
    throw new Error('An individual replay does not belong to the selected series summary.');
  }
  if (sorted.length > 3) throw new Error('Choose no more than three games from one series.');
  const first = sorted[0].parsed;
  const names = sorted.find(({ parsed }) => parsed.names.length)?.parsed.names ?? [];
  const opponentPreview = sorted.find(({ parsed }) => parsed.opponentPreview.length)?.parsed.opponentPreview ?? [];
  if (sorted.some(({ parsed }) => toID(parsed.opponent) !== toID(first.opponent) ||
      !samePreview(parsed.names, names) || !samePreview(parsed.opponentPreview, opponentPreview))) {
    throw new Error('Choose replays from a single series against the same opponent with the same teams.');
  }
  return { games: sorted.map(({ parsed }) => parsed.game), names, opponentPreview, opponent: first.opponent,
    replayIds: sorted.map(({ id }) => id) };
}
