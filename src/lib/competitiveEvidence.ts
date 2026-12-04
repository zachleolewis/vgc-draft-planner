import type { EvidenceEntry } from '../../shared/types.ts';

type WinEntry = { name: string; win: number | null; sample: number | null };
type EvidenceRow = {
  key: string;
  name: string;
  usage: EvidenceEntry | null;
  win: WinEntry | null;
};

/** Join only within one entity; presence percentage and win percentage remain distinct. */
export function mergeRankedEvidence(
  observed: EvidenceEntry[] | undefined,
  winRecords: WinEntry[],
  minPct = 0,
): EvidenceRow[] {
  const byName = new Map<string, EvidenceRow>();
  const keyFor = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  const entryFor = (name: string) => {
    const key = keyFor(name);
    if (!key || key === 'other' || key === 'nothing') return null;
    let entry = byName.get(key);
    if (!entry) {
      entry = { key, name, usage: null, win: null };
      byName.set(key, entry);
    }
    return entry;
  };

  for (const usage of observed || []) {
    if (!usage?.name) continue;
    const entry = entryFor(usage.name);
    if (entry && !entry.usage) entry.usage = usage;
  }
  for (const win of winRecords) {
    if (!win?.name) continue;
    const entry = entryFor(win.name);
    if (entry && !entry.win) entry.win = win;
  }

  return [...byName.values()].filter(entry =>
    minPct <= 0 || entry.usage?.pct == null || Number(entry.usage.pct) >= minPct,
  );
}

export function fmtPct(val: number | null | undefined): string {
  return val == null || !Number.isFinite(Number(val)) ? '—' : `${Number(val).toFixed(1)}%`;
}

export function fmtSample(n: number | null | undefined): string {
  const num = Number(n ?? 0);
  return num >= 10000 ? `${(num / 1000).toFixed(1)}k` : num.toLocaleString();
}

export function clampPct(val: number | null | undefined): number {
  if (val == null || !Number.isFinite(Number(val))) return 0;
  return Math.max(0, Math.min(100, Number(val)));
}
export function rankedEvidenceText(m: ReturnType<typeof mergeRankedEvidence>[number]): string {
  const parts: string[] = [];
  if (m.usage?.pct != null) parts.push(`${fmtPct(m.usage.pct)} observed`);
  if (m.win?.win != null) {
    parts.push(`${fmtPct(m.win.win)} team win${m.win.sample ? ` (n=${fmtSample(m.win.sample)})` : ''}`);
  }
  return parts.join(' · ') || 'No observations';
}
