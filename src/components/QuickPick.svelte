<script lang="ts" module>
  /** Ephemeral navigation from Inspector. The coach and pick guard against stale requests. */
  export type PickReviewSeed = { id: string; pick: number; coachId: string; token: number };
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { CompactRow } from '../../shared/types.ts';
  import PokemonSearch from './PokemonSearch.svelte';
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { coachIndex, pickNumber, reviewSeed = null, onConsumeReview }: {
    coachIndex: number; pickNumber: number; reviewSeed?: PickReviewSeed | null; onConsumeReview?: () => void;
  } = $props();
  let searching = $state(false);
  let chosen = $state<{ id: string; pick: number; coachId: string; cost: number | null; remaining: number; fromInspector: boolean } | null>(null);
  // A replacement may have the same coach and turn number. Never carry its predecessor's consent forward.
  let reviewDraft = $state.raw<typeof store.draftState | null>(null);
  const coach = $derived(store.draftState.coaches[coachIndex]);
  const pickedOption = $derived(chosen && chosen.pick === pickNumber && chosen.coachId === coach?.id ? store.dataById.get(chosen.id) : null);
  const reason = $derived(pickedOption ? store.validatePick(pickedOption, coachIndex) : null);
  const remaining = $derived(coach ? store.pointCap - store.spentFor(coach.id) : 0);
  const changedReview = $derived(Boolean(chosen && pickedOption && (reviewDraft !== store.draftState || chosen.cost !== pickedOption.c || chosen.remaining !== remaining)));

  function choose(row: CompactRow, fromInspector = false) {
    if (!coach || !store.currentTurn || store.currentTurn.coachIndex !== coachIndex) return;
    reviewDraft = store.draftState;
    chosen = { id: row.id, pick: pickNumber, coachId: coach.id, cost: row.c, remaining, fromInspector };
    searching = false;
    // Focus the review, not its commit button: another Enter must not accidentally record.
    void tick().then(() => {
      const heading = document.getElementById('quick-review-heading');
      if (heading && chosen?.id === row.id) {
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }

  let processedToken: number | null = null;
  $effect(() => {
    const seed = reviewSeed;
    if (!seed || seed.token === processedToken) return;
    processedToken = seed.token;
    untrack(() => {
      const row = store.dataById.get(seed.id);
      if (row && seed.pick === pickNumber && seed.coachId === coach?.id) choose(row, true);
      onConsumeReview?.();
    });
  });

  function cancel() {
    const fromInspector = chosen?.fromInspector;
    chosen = null;
    void tick().then(() => {
      const origin = fromInspector ? document.getElementById('draftSelected') : null;
      (origin ?? document.getElementById('quickPickInput'))?.focus();
    });
  }

  function record() {
    if (!pickedOption || reason || changedReview || store.draftState.mode !== 'live' ||
        store.currentTurn?.coachIndex !== coachIndex || store.turnCursor + 1 !== pickNumber) return;
    if (store.draftForCoach(pickedOption.id, coachIndex)) {
      chosen = null;
      searching = false;
      void tick().then(() => (document.getElementById('quickPickInput') ?? document.getElementById('recent-picks-heading'))?.focus());
    }
  }
</script>

<div class="record-pick">
  <PokemonSearch rows={store.data} label="Find a Pokémon to record" inputId="quickPickInput" helpId="quick-pick-help"
    placeholder="Name or form" focusOnMount={false} openOnFocus={false} restoreFocus={false}
    status={row => { const issue = store.validatePick(row, coachIndex); return issue ? {label: 'Unavailable: ' + issue} : {}; }}
    onedit={text => { chosen = null; searching = !!text.trim(); }}
    onpick={id => { const row = store.dataById.get(id); if (row) choose(row); }} />
  <p id="quick-pick-help" class="muted">Record the exact form for {coach?.name ?? 'the coach on the clock'}.</p>
  {#if pickedOption}
    <section class="pick-review" aria-labelledby="quick-review-heading">
      <h3 id="quick-review-heading" tabindex="-1">Review live pick</h3>
      <p class="review-turn">Round {store.currentTurn?.round} · Pick {pickNumber} · {coach?.name}</p>
      <div aria-live="polite">
      <div class="review-form"><SpriteIcon row={pickedOption} /><strong>{pickedOption.n} · {pickedOption.c == null ? 'Unpriced' : pickedOption.c + ' pts'}</strong></div>
      {#if reason}<p>{reason}</p>
      {:else if pickedOption.c != null}<p>{coach?.name} would have {remaining - pickedOption.c} pts left.</p>{/if}
      {#if changedReview}<p>Draft or catalog changed. Review again.</p>{/if}
      </div>
      <div class="actions">
        <button type="button" class="btn small primary" disabled={Boolean(reason) || changedReview} onclick={record}>
          Record pick
        </button>
        {#if changedReview && !reason}<button type="button" class="btn small" onclick={() => { if (pickedOption) choose(pickedOption, chosen?.fromInspector); }}>Update review</button>{/if}
        <button type="button" class="btn small" onclick={cancel}>Cancel review</button>
      </div>
    </section>
  {:else if store.selectedRow && !searching}
    <button type="button" class="btn small" onclick={() => { if (store.selectedRow) choose(store.selectedRow); }}>
      Use inspected: {store.selectedRow.n}
    </button>
  {/if}
</div>

<style>
  .record-pick { display: grid; gap: 5px; min-width: 0; }
  p { margin: 2px 0; line-height: 1.35; }
  .record-pick > button { justify-self: start; }
  .pick-review { overflow-wrap: anywhere; }
  .pick-review { border: 1px solid var(--line2); background: var(--panel2); padding: 7px; }
  .pick-review h3 { font-size: var(--fs-base, 1rem); margin: 0; scroll-margin-block: calc(var(--planner-chrome, 60px) + 8px) 12px; }
  .pick-review h3:focus-visible { outline: 2px solid var(--sel); outline-offset: 2px; }
  .review-form { display: flex; align-items: center; gap: .5rem; }
  .review-turn { color: var(--muted); }
  .actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
</style>
