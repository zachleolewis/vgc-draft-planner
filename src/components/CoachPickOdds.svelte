<script lang="ts">
  import { onMount } from 'svelte';
  import OddsWorker from '../lib/pickOdds.worker.ts?worker&inline';
  import { pickEvidence } from '../lib/pickEvidence.ts';
  import type { PickOddsInput, nextPickOdds } from '../lib/pickOdds.ts';
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { coachId }: { coachId: string } = $props();
  let worker = $state.raw<Worker | null>(null);
  let result = $state.raw<ReturnType<typeof nextPickOdds> | null>(null);
  let error = $state('');
  let requestId = 0;
  const pool = $derived(pickEvidence(store.data, store.configMeta?.leagueRules?.regulation));

  onMount(() => {
    try {
      const w = new OddsWorker();
      w.onmessage = (event) => {
        if (event.data.id !== requestId) return;
        if (event.data.error) error = 'Estimate unavailable.';
        else result = event.data.result;
      };
      w.onerror = () => { error = 'This browser can’t show odds.'; };
      worker = w;
      return () => w.terminate();
    } catch {
      error = 'This browser can’t show odds.';
    }
  });

  $effect(() => {
    if (!worker) return;
    const id = ++requestId;
    result = null;
    error = '';
    const draft = store.draftState;
    const rosters = store.rosters;
    // Clone the state into plain values before sending it across the worker boundary.
    const input: PickOddsInput = {
      target: coachId,
      formOwnership: { ...store.formOwnership },
      pool,
      coaches: draft.coaches.map((coach, index) => {
        const roster = [...(rosters[coach.id] ?? [])];
        return { id:coach.id, roster, rosterSpecies:roster.map(id => store.rosterSpeciesFor(id)), remainingSlots:Math.max(0, store.pickCount - roster.length - (store.passesBySeat[index] ?? 0)),
          remainingPoints:store.budgetStatusFor(coach.id) === 'unknown' ? null : store.pointCap - store.spentFor(coach.id) };
      }),
      turns: store.draftOrder.slice(store.turnCursor, store.turnCursor + 17).map(t=>draft.coaches[t.coachIndex]?.id ?? ''),
    };
    // Include the requested coach so the model can distinguish a long horizon from no remaining turn.
    if (!input.turns.includes(coachId)) {
      const remaining = store.draftOrder.findIndex((t, i) => i >= store.turnCursor && draft.coaches[t.coachIndex]?.id === coachId);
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
    <details class="about ui-note">
      <summary>How these odds work</summary>
      <p>Strength, role fit, scarcity, and what the remaining points can buy. Over-budget picks are excluded.</p>
      <p>{#if result.intervening}{result.intervening} intervening picks · {result.completed}/{result.trials} paths reached this turn.{:else}On the clock. Three equally weighted strategies.{/if} Only the top three are shown.</p>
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
