<script lang="ts">
  import type { DraftLens, EvidencePeriod } from '../../shared/types.ts';
  import { publicProfile } from '../lib/profile.ts';
  import { store } from '../lib/state.svelte.ts';
  let { prefix = 'board', compact = false }: {prefix?:string;compact?:boolean}=$props();
</script>

<div class="evidence-controls" class:compact>
  {#if publicProfile}
    <label>
      <span>Format</span>
      <select id={prefix+'-evidence-period'} class="btn small" aria-label="Evidence format" title="Current Regulation M-D or past Regulation M-C"
        value={store.evidencePeriod} onchange={e=>store.setEvidencePeriod(e.currentTarget.value as EvidencePeriod)}>
        <option value="current">{compact?'M-D':'Current M-D'}</option>
        <option value="archive">{compact?'M-C':'Past M-C'}</option>
      </select>
    </label>
  {/if}
  <label>
    <span>Source</span>
    <select id={prefix==='board'?'lensSelect':prefix+'-evidence-source'} class="btn small"
      aria-label="Data source" title="Tournament, ranked ladder, or both" value={store.evidenceLens} onchange={e=>store.setLens(e.currentTarget.value as DraftLens)}>
      <option value="combined">Both</option>
      <option value="tournament">{compact?'Events':'Tournament'}</option>
      <option value="smogon">Ranked</option>
    </select>
  </label>
</div>

<style>
  .evidence-controls { display:flex; flex-wrap:wrap; gap:.45rem .8rem; align-items:end; min-width:0; }
  label { display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .4rem; min-width:0; color:var(--muted); }
  label span { font-size:var(--fs-xs); }
  select { width:auto; max-width:100%; min-width:0; }
  @media (max-width: 100rem) { .compact label span { display:none; } .compact { gap:.35rem; } .compact select { padding-inline:.38rem; min-block-size:36px; } }
</style>
