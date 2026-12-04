<script lang="ts">
  import { MOVE_CATEGORY_GLYPHS } from '../../shared/scoring.ts';
  import type { CompactRow } from '../../shared/types.ts';
  import { mergeRankedEvidence, rankedEvidenceText, fmtSample, clampPct } from '../lib/competitiveEvidence.ts';

  let { row, evMinPct, kind, onMove, allowMove, compact = false }: {
    row: CompactRow;
    evMinPct: number;
    kind: 'moves' | 'spreads';
    compact?: boolean;
    onMove?: (name: string, key: string) => void;
    allowMove?: (name: string) => boolean;
  } = $props();

  const moves = $derived(mergeRankedEvidence(row.mv, (row.sdm || [])
    .map(m => ({ name: m.name, win: m.win, sample: m.usage })))
    .filter(m => !allowMove || allowMove(m.name)));
  const hasMoves = $derived(allowMove ? moves.length > 0 : Boolean(row.mv?.length || row.sdm?.length || row.tm || row.cm));
  const moveEvidence = $derived(moves.filter(m => evMinPct <= 0 || m.usage?.pct == null || Number(m.usage.pct) >= evMinPct));
  const filteredSpreads = $derived(
    (row?.sp || [])
      .filter(e => e && e.name !== 'Other' && e.name !== 'nothing' && (e.pct == null || Number(e.pct) >= evMinPct))
      .slice(0, 8)
  );
  function formatMoveLabel(m: {
    name: string;
    category?: string;
    basePower?: number | null;
    accuracy?: number | string | boolean | null;
  }): string {
    const cat = (m.category && MOVE_CATEGORY_GLYPHS[m.category]) || '';
    const acc = m.accuracy === true ? '—' : (m.accuracy ?? '—');
    const stats = m.category && m.category !== 'Status' ? ` ${m.basePower || '—'}/${acc}` : '';
    return `${cat ? cat + " " : ""}${m.name}${stats}`;
  }
</script>

{#if kind === 'moves'}
  {#if hasMoves}
    <div class="evidence-item" data-common-moves>
      <div class="k">{allowMove ? 'Common moves' : 'Moves'}</div>
      <div class="v">
        {#if moveEvidence.length}
          {#each moveEvidence.slice(0, 12) as m (m.key)}
            <div class="source-evidence-row" class:compact>
              <button type="button" class="move-chip {m.usage?.type ? `ty-${String(m.usage.type).toLowerCase()}` : ''}"
                data-wiki-kind="move" data-wiki-key={m.name} data-wiki-move={allowMove ? 'common-' + m.key : undefined}
                onclick={() => onMove?.(m.name, m.key)}>
                {formatMoveLabel(m.usage || m)}
              </button>
              <span class="muted">{rankedEvidenceText(m)}</span>
            </div>
          {/each}
        {:else if !allowMove && !row.mv?.length && !row.sdm?.length}
          {#if row.tm}<div>Observed: {row.tm}</div>{/if}
          {#if row.cm}<div>Team win: {row.cm}</div>{/if}
        {:else}
          <span class="muted">No moves meet the usage threshold.</span>
        {/if}
      </div>
    </div>
  {/if}
{:else}
  {#if row.sp?.length}
    <div class="evidence-item" data-common-spreads>
      <div class="k">Common spreads</div>
      <div class="v">
        <div class="spread-legend muted">
          Format: Nature : HP / Atk / Def / SpA / SpD / Spe (SPs)
        </div>
        {#if filteredSpreads.length}
          {#each filteredSpreads as sp (sp.name)}
            {@const pctVal = clampPct(sp.pct)}
            <div class="bar-row" class:compact>
              <span class="bar-label">{sp.name}</span>
              <div class="meter-track"><div class="meter-fill" style:width="{pctVal.toFixed(0)}%"></div></div>
              <span class="bar-val">
                {sp.pct == null
                  ? 'no data'
                  : `${Number(sp.pct).toFixed(1)}%${sp.n ? ` (${fmtSample(Number(sp.n))})` : ''}`}
              </span>
            </div>
          {/each}
        {:else}
          <span class="muted">No data</span>
        {/if}
      </div>
    </div>
  {:else if row.ts}
    <div class="evidence-item" data-common-spreads>
      <div class="k">Common spreads</div>
      <div class="v">{row.ts}</div>
    </div>
  {/if}
{/if}

<style>
  .source-evidence-row { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; padding-block: 2px; }
  .source-evidence-row > :last-child { text-align: right; }
  .move-chip { cursor: pointer; border: 0; text-align: left; }
  .source-evidence-row.compact { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); }
  .source-evidence-row.compact .move-chip { min-width: 0; justify-self: start; white-space: normal; text-align: start; }
  .bar-row.compact { grid-template-columns: minmax(0, 1fr) minmax(16px, 12%) max-content; gap: 6px; }
  .bar-row.compact .meter-track { min-width: 0; }
  .bar-row.compact .bar-label { display: block; white-space: normal; overflow-wrap: anywhere; }
</style>
