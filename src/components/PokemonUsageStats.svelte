<script lang="ts">
  import type { CompactRow } from '../../shared/types.ts';
  import { fmtPct, fmtSample } from '../lib/competitiveEvidence.ts';
  import { store } from '../lib/state.svelte.ts';

  let { row }: { row: CompactRow } = $props();
  const evidenceSources = $derived(store.rankingSources(row));
</script>

<div class="detail-cell" data-usage-stat>
  <div class="k">Usage / ladder position</div>
  <div class="v">
    {#each evidenceSources as metric (metric.source)}
      <div title={metric.evidenceNote ?? metric.label}>
        {metric.source}: {metric.rank != null ? '#'+metric.rank+' / '+metric.rankTotal : metric.u == null ? (metric.evidenceStatus ?? 'Not available') : fmtPct(metric.u)}
        {#if metric.tc}<span class="muted"> · {metric.tc} Top 8</span>{/if}
      </div>
    {/each}
  </div>
</div>
<div class="detail-cell" data-usage-stat>
  <div class="k">Win rate &amp; sample</div>
  <div class="v">
    {#each evidenceSources as metric (metric.source)}
      <div title={metric.evidenceNote ?? metric.label}>
        {metric.source}: {metric.w == null ? 'No measured win rate' : fmtPct(metric.w)}
        {#if metric.ws != null}
          <span class="muted">({fmtSample(metric.ws)} {metric.source === 'Tournament' ? 'team-set records' : 'battles'}{metric.ciw != null ? `, ±${metric.ciw}%` : ''})</span>
        {/if}
        {#if metric.source === 'Ranked' && (row.note || '').includes('combines base and Mega')}
          <span class="muted">(Base + Mega)</span>
        {/if}
      </div>
    {/each}
  </div>
</div>
