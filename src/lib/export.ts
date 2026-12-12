import type { CompactRow, ComputedMetrics } from '../../shared/types.ts';
import { requiredItemFallback, typesOf, valueStatus } from '../../shared/scoring.ts';

export interface ExportCsvOptions {
  rosterIds: string[];
  rosterCostFor?: (id: string) => number | null;
  dataById: Map<string, CompactRow>;
  computedMap: Map<string, ComputedMetrics>;
  requiredItems?: Record<string, string>;
  coachName?: string;
}

function fmtNum(value: number | null | undefined, digits = 1): string {
  return value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits);
}

function triggerDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Build a CSV string and filename for a coach's drafted or planned roster. */
export function buildRosterCsv({ rosterIds, rosterCostFor, dataById, computedMap, requiredItems, coachName }: ExportCsvOptions): {
  csv: string;
  filename: string;
} {
  const header = [
    'Pick',
    'Pokémon',
    'Species',
    'Points',
    'Balanced Score',
    'Raw Value / Point',
    'Verified Value Rank',
    'Value Evidence',
    'Confidence',
    'Usage %',
    'Win %',
    'Win Sample',
    'Roles',
    'Types',
    'Required Item',
    'Notes',
  ];

  const rows = rosterIds.map((id, i) => {
    const r = dataById.get(id);
    const c = computedMap.get(id);
    return [
      i + 1,
      r?.n || id,
      r?.s || '',
      (rosterCostFor ? rosterCostFor(id) : r?.c) ?? '',
      fmtNum(c?.balanced),
      fmtNum(c?.value, 2),
      c?.valueRank ?? '',
      r ? valueStatus(r, computedMap) : '',
      r?.cf || '',
      r?.u ?? '',
      r?.w ?? '',
      r?.ws ?? '',
      r?.roles || '',
      r ? typesOf(r).join('/') : '',
      r ? requiredItemFallback(r, requiredItems) || '' : '',
      r?.note || '',
    ];
  });

  function csvCell(value: string | number): string {
    const text = String(value);
    const formula = typeof value === 'string' && /^\s*[=+@-]/.test(text)
      && text !== '-' && !/^-?\d+(?:\.\d+)?$/.test(text);
    return '"' + (formula ? "'" : '') + text.replace(/"/g, '""') + '"';
  }

  const csv = [header, ...rows]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n');

  const safeCoach = (coachName || 'Roster').replace(/[^\w.-]+/g, '_');
  return {
    csv,
    filename: `CTCL_M-D_${safeCoach}.csv`,
  };
}

/** Export a coach's roster as a downloadable CSV file and return the generated CSV string. */
export function exportCsv(opts: ExportCsvOptions): string {
  const { csv, filename } = buildRosterCsv(opts);
  if (typeof Blob !== 'undefined') {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, filename);
  }
  return csv;
}

/** Name a backup by its league and the device-local date of export. */
export function leagueBackupFilename(leagueName: string, exportedAt: string): string {
  const date = new Date(exportedAt);
  const slug = leagueName.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const name = [...slug].slice(0, 55).join('').replace(/-$/, '') || 'Draft-League';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${name}-Backup-${year}-${month}-${day}.json`;
}

/** Export a JSON-serializable object as a downloadable `.json` file. */
export function exportJson(dataObj: unknown, filename = 'CTCL_M-D_Plan.json'): string {
  const json = JSON.stringify(dataObj, null, 2);
  if (typeof Blob !== 'undefined') {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    triggerDownload(blob, filename);
  }
  return json;
}
