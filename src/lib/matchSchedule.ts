import type { Coach, ScheduledMatch } from '../../shared/types.ts';

export const SCHEDULE_LIMIT = 256;
export const MATCH_NOTES_LIMIT = 1500;
export const MATCH_NAME_LIMIT = 80;

const nameKey = (name: string) => name.trim().normalize('NFKC').toLowerCase();
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const timeText = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validMatchDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const when = Date.parse(value + 'T12:00:00Z');
  return Number.isFinite(when) && new Date(when).toISOString().slice(0, 10) === value;
}

export function localMatchFields(instant: Date): { date: string; time: string } {
  const two = (n: number) => String(n).padStart(2, '0');
  return {
    date: String(instant.getFullYear()).padStart(4, '0') + '-' + two(instant.getMonth() + 1) + '-' + two(instant.getDate()),
    time: two(instant.getHours()) + ':' + two(instant.getMinutes()),
  };
}

function checkStart(date: string, time: string): string | null {
  if (date && !validMatchDate(date)) throw new Error('Choose a valid date.');
  if (!time) return null;
  if (!date || !timeText.test(time)) throw new Error('Add a date and a valid start time.');
  const start = new Date(date + 'T' + time + ':00');
  if (!Number.isFinite(start.valueOf()) || localMatchFields(start).date !== date || localMatchFields(start).time !== time)
    throw new Error('That local time does not exist. Choose another time.');
  return start.toISOString();
}

export function linkedMatchCoach(match: Pick<ScheduledMatch, 'opponentId' | 'opponentName'>, coaches: readonly Coach[], myId?: string) {
  const exact = coaches.find(c => c.id === match.opponentId);
  if (exact) return exact.id !== myId ? exact : undefined;
  const matches = coaches.filter(c => nameKey(c.name) === nameKey(match.opponentName));
  return matches.length === 1 && matches[0].id !== myId ? matches[0] : undefined;
}

export interface MatchInput {
  week: number;
  opponentId: string | null;
  opponentName: string;
  date: string;
  time: string;
  notes: string;
}

export function matchFromInput(input: MatchInput, id: string, schedule: readonly ScheduledMatch[],
  coaches: readonly Coach[], myId?: string): ScheduledMatch {
  const original = schedule.find(m => m.id === id);
  if (!original && schedule.length >= SCHEDULE_LIMIT) throw new Error('This schedule is full.');
  if (!Number.isSafeInteger(input.week) || input.week < 1 || input.week > 999) throw new Error('Enter a week from 1 to 999.');
  const selected = input.opponentId ? coaches.find(c => c.id === input.opponentId) : undefined;
  if (input.opponentId && !selected) throw new Error('Choose an opponent from the current league.');
  const opponentName = (selected?.name ?? input.opponentName).trim();
  if (!opponentName || opponentName.length > MATCH_NAME_LIMIT || /[\r\n\t]/.test(opponentName))
    throw new Error('Enter an opponent name up to ' + MATCH_NAME_LIMIT + ' characters.');
  const self = coaches.find(c => c.id === myId);
  if (selected?.id && selected.id === myId || self && nameKey(opponentName) === nameKey(self.name))
    throw new Error('Choose a coach other than yourself.');
  const opponentId = linkedMatchCoach({opponentId:selected?.id ?? null,opponentName},coaches,myId)?.id ?? null;
  if (schedule.some(m => m.id !== id && m.week === input.week &&
      (opponentId && m.opponentId === opponentId || nameKey(m.opponentName) === nameKey(opponentName))))
    throw new Error('That opponent is already scheduled for this week.');
  const notes = input.notes.trim();
  if (notes.length > MATCH_NOTES_LIMIT) throw new Error('Keep match notes under ' + (MATCH_NOTES_LIMIT + 1) + ' characters.');
  const localOriginal = original?.startsAt ? localMatchFields(new Date(original.startsAt)) : null;
  const startsAt = localOriginal?.date === input.date && localOriginal.time === input.time
    ? original!.startsAt : checkStart(input.date, input.time);
  const unchangedOpponent = original && (original.opponentId && original.opponentId === opponentId ||
    nameKey(original.opponentName) === nameKey(opponentName));
  if (original?.played && !unchangedOpponent) throw new Error('Mark this match upcoming before changing its opponent.');
  return {id,week:input.week,opponentId,opponentName,date:input.date || null,startsAt,notes,
    played:unchangedOpponent ? original.played : false,
    ...(unchangedOpponent && original.rosters ? {rosters:original.rosters} : {})};
}

/** A clipboard grid from Sheets/Excel. Keep imports atomic and never guess reordered columns. */
export function parseMatchPaste(input: string): MatchInput[] {
  if (input.length > 24000) throw new Error('Paste a smaller schedule.');
  const lines = input.replace(/^\uFEFF/,'').split(/\r?\n/).map((line,index) => ({line,index})).filter(({line})=>line.trim());
  if (lines[0]?.line.split('\t')[0].trim().toLowerCase() === 'week') lines.shift();
  if (!lines.length || lines.length>SCHEDULE_LIMIT) throw new Error('Paste between 1 and ' + SCHEDULE_LIMIT + ' match rows.');
  return lines.map(({line,index})=>{
    const values = line.split('\t').map(s=>s.trim());
    const [week,opponentName,date='',time=''] = values;
    if (values.length < 2 || values.length > 4 || !/^\d+$/.test(week) || !opponentName)
      throw new Error('Line ' + (index + 1) + ': use Week, Opponent, optional Date and Time, separated by tabs.');
    if (date && !validMatchDate(date)) throw new Error('Line ' + (index + 1) + ': use YYYY-MM-DD for the date.');
    if (time && (!date || !timeText.test(time))) throw new Error('Line ' + (index + 1) + ': use HH:MM with a date.');
    return {week:Number(week),opponentId:null,opponentName,date,time,notes:''};
  });
}


export function isDrafteonSchedulePaste(input: string): boolean {
  return /https:\/\/drafteon\.com\/users\/[^\s)]+\/stats/i.test(input) &&
    /^\s*WEEK\s+#?\d+(?:\s*svg)?\s*$/im.test(input);
}

/** Reads only text the user copied. No request is made to Drafteon. */
export function parseDrafteonSchedulePaste(input: string, myName: string): { inputs: MatchInput[]; missingWeeks: number[] } {
  if (input.length > 300000) throw new Error('Paste a smaller set of Drafteon weeks.');
  if (!myName.trim()) throw new Error('Enter your Drafteon username to find your matches.');
  let week=0;
  const inputs: MatchInput[]=[];
  const seen=new Set<string>();
  for (const line of input.split(/\r?\n/)) {
    const header=line.match(/^\s*WEEK\s+#?(\d+)(?:\s*svg)?\s*$/i);
    if (header) { week=Number(header[1]); continue; }
    if (!week || week>999 || !/\|\s*versus\s*\|/i.test(line)) continue;
    const names=[...line.matchAll(/\[([^\]\r\n]{1,80})\]\(https:\/\/drafteon\.com\/users\/[a-z0-9_-]+\/stats\)/gi)].map(m=>m[1]);
    if (names.length!==2 || names.filter(n=>nameKey(n)===nameKey(myName)).length!==1) continue;
    const opponentName=names.find(n=>nameKey(n)!==nameKey(myName))!;
    const key=week+':'+nameKey(opponentName);
    if (seen.has(key)) continue;
    seen.add(key);
    inputs.push({week,opponentId:null,opponentName,date:'',time:'',notes:''});
  }
  if (!inputs.length) throw new Error('No matching Drafteon rows found. Check your username, or paste Week and Opponent columns.');
  if (inputs.length>SCHEDULE_LIMIT) throw new Error('Paste at most '+SCHEDULE_LIMIT+' matches at a time.');
  const total=Number(input.match(/WEEK\s+\d+\s+OF\s+(\d+)(?!\d)/i)?.[1]);
  const found=new Set(inputs.map(row=>row.week));
  const missingWeeks=Number.isSafeInteger(total) && total>0 && total<=999
    ? Array.from({length:total},(_,i)=>i+1).filter(n=>!found.has(n)) : [];
  return {inputs,missingWeeks};
}

export function reviewMatchBatch(inputs: readonly MatchInput[], schedule: readonly ScheduledMatch[],
  coaches: readonly Coach[], myId: string | undefined, idFor: (index: number) => string) {
  const next=[...schedule];
  return inputs.map((input,index)=>{
    try {
      const match=matchFromInput(input,idFor(index),next,coaches,myId);
      next.push(match);
      return {match, error:null};
    } catch (cause) {
      return {match:null, error:(cause as Error).message};
    }
  });
}

const rosterIds = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 120))].slice(0, 99)
  : [];

export function normalizeSchedule(raw: unknown): ScheduledMatch[] {
  if (!Array.isArray(raw)) return [];
  const schedule: ScheduledMatch[] = [];
  const seen = new Set<string>();
  for (const m of raw.slice(0, SCHEDULE_LIMIT)) {
    if (!record(m) || typeof m.id !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(m.id) || seen.has(m.id) ||
        typeof m.week !== 'number' || !Number.isSafeInteger(m.week) || m.week < 1 || m.week > 999 ||
        typeof m.opponentName !== 'string' || !m.opponentName.trim() || /[\r\n\t]/.test(m.opponentName)) continue;
    const date = typeof m.date === 'string' && validMatchDate(m.date) ? m.date : null;
    const epoch = typeof m.startsAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(m.startsAt)
      ? Date.parse(m.startsAt) : NaN;
    const played = m.played === true;
    seen.add(m.id);
    schedule.push({id:m.id,week:m.week,opponentName:m.opponentName.trim().slice(0,MATCH_NAME_LIMIT),
      opponentId:typeof m.opponentId === 'string' ? m.opponentId.slice(0,120) || null : null,
      date,startsAt:date && Number.isFinite(epoch) && new Date(epoch).toISOString() === m.startsAt ? m.startsAt : null,
      notes:typeof m.notes === 'string' ? m.notes.slice(0,MATCH_NOTES_LIMIT) : '',played,
      ...(played && record(m.rosters) ? {rosters:{mine:rosterIds(m.rosters.mine),opponent:rosterIds(m.rosters.opponent)}} : {})});
  }
  return schedule;
}

export function visibleMatchDay(match: ScheduledMatch): string | null {
  return match.startsAt ? localMatchFields(new Date(match.startsAt)).date : match.date;
}

export function scheduledMatchOrder(a: ScheduledMatch, b: ScheduledMatch): number {
  return a.week - b.week || (visibleMatchDay(a) ?? '~').localeCompare(visibleMatchDay(b) ?? '~') ||
    (a.startsAt ?? '~').localeCompare(b.startsAt ?? '~') || a.opponentName.localeCompare(b.opponentName);
}

export function nextMatch(schedule: readonly ScheduledMatch[], now: Date) {
  const today = localMatchFields(now).date;
  const pending = schedule.filter(m => !m.played);
  const dated = pending.filter(m => m.startsAt ? Date.parse(m.startsAt) >= now.valueOf() :
    Boolean(m.date && m.date >= today));
  return dated.sort((a,b) => (visibleMatchDay(a) ?? '~').localeCompare(visibleMatchDay(b) ?? '~') ||
    (a.startsAt ?? '~').localeCompare(b.startsAt ?? '~') || scheduledMatchOrder(a,b))[0] ??
    pending.filter(m => !m.date).sort(scheduledMatchOrder)[0] ?? null;
}

export function nextOpenWeek(schedule: readonly ScheduledMatch[]): number {
  const occupied = new Set(schedule.map(m => m.week));
  for (let n=1; n<=999; n++) if (!occupied.has(n)) return n;
  return 999;
}

export function matchDateText(match: ScheduledMatch): string {
  if (match.startsAt) return new Intl.DateTimeFormat(undefined,
    {weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})
    .format(new Date(match.startsAt));
  if (match.date) return new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
    .format(new Date(match.date + 'T12:00:00Z')) + ' · time TBD';
  return 'Date TBD';
}
