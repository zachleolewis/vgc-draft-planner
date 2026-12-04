<script lang="ts">
  import { onMount } from 'svelte';
  import { legal } from '../../shared/scoring.ts';
  import OddsWorker from '../lib/pickOdds.worker.ts?worker&inline';
  import { coachRoles } from '../lib/coachRoles.ts';
  import type { PickOddsInput, nextPickOdds } from '../lib/pickOdds.ts';
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { coachId }: { coachId: string } = $props();
  let worker = $state.raw<Worker | null>(null);
  let result = $state.raw<ReturnType<typeof nextPickOdds> | null>(null);
  let error = $state('');
  let requestId = 0;

  onMount(() => {
    try {
      const w = new OddsWorker();
      w.onmessage = (event) => {
        if (event.data.id !== requestId) return;
        if (event.data.error) error = 'Estimate unavailable.';
        else result = event.data.result;
      };
      w.onerror = () => { error = 'Pick estimates are unavailable in this browser.'; };
      worker = w;
      return () => w.terminate();
    } catch {
      error = 'Pick estimates are unavailable in this browser.';
    }
  });

  $effect(() => {
    if (!worker) return;
    const id = ++requestId;
    result = null;
    error = '';
    const draft = store.draftState;
    const strengths = store.computed;
    const rosters = store.rosters;
    // Clone the state into plain values before sending it across the worker boundary.
    const input: PickOddsInput = {
      target: coachId,
      pool: store.data.filter(r => legal(r) && r.c !== null && r.c > 0).map(row => ({
        id: row.id, name: row.n, species: row.s || row.id, points: row.c!,
        strength: Math.max(0,Math.min(1,(strengths.get(row.id)?.absolute ?? 50)/100)),
        roles: coachRoles(row).strong.map(e => ({role:e.role,share:(e.evidence?.share ?? 0)/100})),
      })),
      coaches: draft.coaches.map(coach => {
        const roster = [...(rosters[coach.id] ?? [])];
        return { id:coach.id, roster, remainingSlots:store.pickCount-roster.length,
          remainingPoints:store.budgetStatusFor(coach.id) === 'unknown' ? null : store.pointCap - store.spentFor(coach.id) };
      }),
      turns: store.draftOrder.slice(draft.picks.length, draft.picks.length + 17).map(t=>draft.coaches[t.coachIndex]?.id ?? ''),
    };
    // Include the requested coach so the model can distinguish a long horizon from no remaining turn.
    if (!input.turns.includes(coachId)) {
      const remaining = store.draftOrder.findIndex((t, i) => i >= draft.picks.length && draft.coaches[t.coachIndex]?.id === coachId);
      if (remaining >= 0) input.turns.push(coachId);
    }
    worker.postMessage({ id, input });
  });

  function percent(value: number) {
    if (value > 0 && value < .01) return '<1%';
    if (value < 1 && value > .99) return '>99%';
    return Math.round(value*100)+'%';
  }
</script>

<div class="pick-outlook" aria-live="polite">
  <p class="muted">Model estimates, not coach history.</p>
  {#if error}<p>{error}</p>
  {:else if !result}<p>Estimating…</p>
  {:else if result.reason}<p>{result.reason}</p>
  {:else}
    <ol aria-label="Most likely next picks">
      {#each result.picks as pick (pick.id)}
        {@const row = store.dataById.get(pick.id)}
        <li>
          {#if row}<SpriteIcon {row} compact lazy />{/if}
          <span>{pick.name}</span><b title={'Across modeled strategies: ' + percent(pick.min) + ' to ' + percent(pick.max)}>{percent(pick.probability)}</b>
        </li>
      {/each}
    </ol>
    <details class="about">
      <summary>How these odds work</summary>
      <p>The model compares strength, roster fit, scarcity and points. It rules out drafted species and picks that would leave too little budget for a full roster.</p>
      <p>{#if result.intervening}{result.intervening} intervening picks · {result.completed}/{result.trials} simulated paths reached this turn.{:else}No intervening picks. Three modeled strategies are weighted equally.{/if} These odds aren’t calibrated to actual coach decisions. Other candidates aren’t shown.</p>
    </details>
  {/if}
</div>
<style>
  .pick-outlook { font-size: var(--fs-xs); }
  p { margin-block: .35rem; }
  ol { list-style:none; margin:0; padding:0; display:grid; gap:.25rem; }
  li { --scout-icon-size: 1.35rem; display:grid; align-items:center; grid-template-columns:auto minmax(0,1fr) auto; gap:.25rem; }
  li b { color:var(--cost); white-space:nowrap; }
  .about summary { margin-top:.3rem; color:var(--muted); cursor:pointer; }
</style>
