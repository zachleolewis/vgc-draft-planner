<script lang="ts" module>
  /** Ephemeral navigation from Inspector. The coach and pick guard against stale requests. */
  export type PickReviewSeed = { id: string; pick: number; coachId: string; token: number };
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { CompactRow } from '../../shared/types.ts';
  import { findPickOptions } from '../lib/liveDesk.ts';
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { coachIndex, pickNumber, reviewSeed = null, onConsumeReview }: {
    coachIndex: number; pickNumber: number; reviewSeed?: PickReviewSeed | null; onConsumeReview?: () => void;
  } = $props();
  let query = $state('');
  let chosen = $state<{ id: string; pick: number; coachId: string; cost: number | null; remaining: number; fromInspector: boolean } | null>(null);
  // A replacement may have the same coach and turn number. Never carry its predecessor's consent forward.
  let reviewDraft = $state.raw<typeof store.draftState | null>(null);
  let searchField: HTMLInputElement | undefined = $state();
  const coach = $derived(store.draftState.coaches[coachIndex]);
  const options = $derived(findPickOptions(store.data, query));
  const pickedOption = $derived(chosen && chosen.pick === pickNumber && chosen.coachId === coach?.id ? store.dataById.get(chosen.id) : null);
  const reason = $derived(pickedOption ? store.validatePick(pickedOption, coachIndex) : null);
  const remaining = $derived(coach ? store.pointCap - store.spentFor(coach.id) : 0);
  const changedReview = $derived(Boolean(chosen && pickedOption && (reviewDraft !== store.draftState || chosen.cost !== pickedOption.c || chosen.remaining !== remaining)));

  function choose(row: CompactRow, fromInspector = false) {
    if (!coach || !store.currentTurn || store.currentTurn.coachIndex !== coachIndex) return;
    reviewDraft = store.draftState;
    chosen = { id: row.id, pick: pickNumber, coachId: coach.id, cost: row.c, remaining, fromInspector };
    query = '';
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

  function handleKey(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
    e.preventDefault();
    const exact = options.filter(option => option.exact);
    const match = exact.length === 1 ? exact[0] : options.length === 1 ? options[0] : null;
    if (match) choose(match.row);
  }

  function cancel() {
    const fromInspector = chosen?.fromInspector;
    chosen = null;
    void tick().then(() => {
      const origin = fromInspector ? document.getElementById('draftSelected') : null;
      (origin ?? searchField)?.focus();
    });
  }

  function record() {
    if (!pickedOption || reason || changedReview || store.draftState.mode !== 'live' ||
        store.currentTurn?.coachIndex !== coachIndex || store.draftState.picks.length + 1 !== pickNumber) return;
    if (store.draftForCoach(pickedOption.id, coachIndex)) {
      chosen = null;
      query = '';
      void tick().then(() => (document.getElementById('quickPickInput') ?? document.getElementById('recent-picks-heading'))?.focus());
    }
  }
</script>

<div class="record-pick">
  <label class="search-label">
    Find a Pokémon to record
    <input id="quickPickInput" class="input" type="search" bind:this={searchField} bind:value={query}
      onkeydown={handleKey} oninput={() => { chosen = null; }} placeholder="Name or form" autocomplete="off" aria-describedby="quick-pick-help" />
  </label>
  <p id="quick-pick-help" class="muted">Choose and record the exact form for {coach?.name ?? 'the coach on the clock'}.</p>
  {#if options.length}
    <ul class="match-list" aria-label="Matching Pokémon">
      {#each options as {row} (row.id)}
        {@const issue = store.validatePick(row, coachIndex)}
        <li><button type="button" class="btn small match" onclick={() => choose(row)}>
          <span>{row.n}</span><span>{issue ? 'Unavailable' : row.c + ' pts'}</span>
        </button></li>
      {/each}
    </ul>
  {:else if query.trim().length >= 2}
    <p class="muted" role="status">No matching Pokémon.</p>
  {/if}
  {#if pickedOption}
    <section class="pick-review" aria-labelledby="quick-review-heading">
      <h3 id="quick-review-heading" tabindex="-1">Review live pick</h3>
      <p class="review-turn">Round {store.currentTurn?.round} · Pick {pickNumber} · {coach?.name}</p>
      <div aria-live="polite">
      <div class="review-form"><SpriteIcon row={pickedOption} /><strong>{pickedOption.n} · {pickedOption.c == null ? 'Unpriced' : pickedOption.c + ' pts'}</strong></div>
      {#if reason}<p>{reason}</p>
      {:else if pickedOption.c != null}<p>{coach?.name} would have {remaining - pickedOption.c} pts left.</p>{/if}
      {#if changedReview}<p>Draft or catalog changed. Review the pick again.</p>{/if}
      </div>
      <div class="actions">
        <button type="button" class="btn small primary" disabled={Boolean(reason) || changedReview} onclick={record}>
          Record pick
        </button>
        {#if changedReview && !reason}<button type="button" class="btn small" onclick={() => { if (pickedOption) choose(pickedOption, chosen?.fromInspector); }}>Update review</button>{/if}
        <button type="button" class="btn small" onclick={cancel}>Cancel review</button>
      </div>
    </section>
  {:else if store.selectedRow && !query.trim()}
    <button type="button" class="btn small" onclick={() => { if (store.selectedRow) choose(store.selectedRow); }}>
      Use inspected: {store.selectedRow.n}
    </button>
  {/if}
</div>

<style>
  .record-pick { display: grid; gap: 5px; min-width: 0; }
  .search-label { display: grid; gap: 4px; }
  input { width: 100%; min-width: 0; }
  p { margin: 2px 0; line-height: 1.35; }
  .record-pick > button { justify-self: start; }
  .match-list { padding: 0; margin: 0; list-style: none; display: grid; gap: 3px; }
  .match { display: flex; justify-content: space-between; width: 100%; text-align: left; gap: 8px; }
  .match span:first-child, .pick-review { overflow-wrap: anywhere; }
  .match span:last-child { flex: 0 0 auto; }
  .pick-review { border: 1px solid var(--line2); background: var(--panel2); padding: 7px; }
  .pick-review h3 { font-size: var(--fs-base, 1rem); margin: 0; scroll-margin-block: calc(var(--planner-chrome, 60px) + 8px) 12px; }
  .pick-review h3:focus-visible { outline: 2px solid var(--sel); outline-offset: 2px; }
  .review-form { display: flex; align-items: center; gap: .5rem; }
  .review-turn { color: var(--muted); }
  .actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
</style>
