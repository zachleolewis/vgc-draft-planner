<script lang="ts">
  import { tick } from 'svelte';
  import { myPickAfter } from '../lib/liveDesk.ts';
  import { store } from '../lib/state.svelte.ts';
  import QuickPick, { type PickReviewSeed } from './QuickPick.svelte';

  let { onHistory, reviewSeed = null, onConsumeReview, onInspect }: {
    onHistory?: () => void; reviewSeed?: PickReviewSeed | null; onConsumeReview?: () => void; onInspect?: (id: string) => void;
  } = $props();
  const cursor = $derived(store.turnCursor);
  const turn = $derived(store.currentTurn);
  const coaches = $derived(store.draftState.coaches);
  const mine = $derived(store.draftState.userIndex);
  const coachOnClock = $derived(turn ? coaches[turn.coachIndex] : null);
  const onClock = $derived(turn?.coachIndex === mine);
  const nextMine = $derived(myPickAfter(store.draftOrder, cursor, mine));
  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const budget = $derived(store.userCoach ? store.pointCap - store.spentFor(store.userCoach.id) : store.pointCap);
  const openSlots = $derived(Math.max(0, store.pickCount - store.userRoster.length));
  const recent = $derived(store.turnHistory.slice(-4).reverse());

  function pass(pick: number, coachId: string) {
    if (store.passTurn(pick, coachId)) {
      void tick().then(() => (document.getElementById('quickPickInput') ?? document.getElementById('recent-picks-heading'))?.focus());
    }
  }
</script>

<div id="liveAssistant" class="live-desk">
  {#if store.draftState.mode !== 'live'}
    <section aria-label="Live draft not started">
      <p>Start the draft to see turns.</p>
      <button type="button" class="btn small" onclick={() => { store.dialogs.setup = true; }}>Set up live draft</button>
    </section>
  {:else}
    <section aria-label="Current draft turn">
      <dl class="turn-grid">
        <div class="clock-card">
          <dt>On the clock</dt>
          <dd>{onClock ? 'You' : coachOnClock?.name ?? 'Draft complete'}</dd>
          {#if turn}<dd class="muted">Round {turn.round} · Pick {cursor + 1} of {store.draftOrder.length}</dd>{/if}
          {#if turn && coachOnClock && !onClock}
            <dd class="muted">{store.pointCap - store.spentFor(coachOnClock.id)} pts and
              {Math.max(0, store.pickCount - (store.rosters[coachOnClock.id]?.length ?? 0))} slots left</dd>
          {/if}
        </div>
        <div class="clock-card">
          <dt>{onClock ? 'Your following turn' : 'Your next turn'}</dt>
          {#if turn && nextMine}
            <dd>Round {nextMine.round} · Pick {nextMine.pick}</dd>
            <dd class="muted">
              {nextMine.intervening === 0 ? 'Back-to-back pick' : nextMine.intervening + (nextMine.intervening === 1 ? ' turn before yours' : ' turns before yours')}
            </dd>
          {:else}<dd>{turn ? 'No turns left' : 'All turns recorded'}</dd>{/if}
        </div>
        <div class="clock-card">
          <dt>Your points left</dt>
          <dd>{#if budgetStatus === 'unknown'}Unavailable{:else}{budgetStatus === 'estimated' ? '≈' : ''}{budget} / {store.pointCap} pts{/if}</dd>
        </div>
        <div class="clock-card">
          <dt>Your roster openings</dt>
          <dd>{openSlots} / {store.pickCount} slots</dd>
        </div>
      </dl>
    </section>
    {#if turn && coachOnClock}
      <section class="record-section" aria-label="Record a draft turn">
        {#key cursor}
          {@const pick = cursor + 1}
          {@const coachId = coachOnClock.id}
          <QuickPick coachIndex={turn.coachIndex} pickNumber={pick} {reviewSeed} {onConsumeReview} />
          <button type="button" class="btn small pass-turn" title="Skip this turn without drafting a Pokémon" onclick={() => pass(pick, coachId)}>Pass turn</button>
        {/key}
      </section>
    {/if}
    <section aria-label="Recent draft picks">
      <div class="recent-heading">
        <h3 id="recent-picks-heading" tabindex="-1">Recent picks</h3>
        {#if onHistory}<button type="button" class="btn small" onclick={onHistory}>View history</button>{/if}
      </div>
      {#if recent.length}
        <ol class="recent-list">
          {#each recent as pick (pick.pick)}
            <li>
              <span class="muted">#{pick.pick}</span>
              {#if pick.kind === 'pass'}
                <span>Passed</span>
              {:else}
              <button type="button" class="link-btn" disabled={!store.dataById.has(pick.pokemonId)} onclick={() => onInspect ? onInspect(pick.pokemonId) : void store.selectMon(pick.pokemonId)}>{store.dataById.get(pick.pokemonId)?.n ?? pick.pokemonId}</button>
              {/if}
              <span class="muted">{coaches.find(coach => coach.id === pick.coachId)?.name ?? pick.coachId}</span>
              {#if pick.kind === 'pick'}<span>{pick.cost} pts</span>{/if}
            </li>
          {/each}
        </ol>
      {:else}<p class="muted">No picks recorded yet.</p>{/if}
    </section>
  {/if}
</div>

<style>
  .live-desk { display: grid; gap: 14px; }
  .turn-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; margin: 0; }
  .clock-card { border: 1px solid var(--line2); padding: 6px; overflow-wrap: anywhere; }
  dt { color: var(--cost); font-size: var(--fs-sm); }
  dd { margin: 3px 0 0; }
  dd:not(.muted) { font-weight: 700; }
  .record-section { display: grid; gap: 6px; }
  .pass-turn { justify-self: start; }
  .recent-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
  .recent-heading h3, p { margin: 0; }
  .recent-list { display: grid; gap: 4px; margin: 6px 0 0; padding: 0; list-style: none; }
  .recent-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px; border-top: 1px solid var(--line); padding-top: 4px; overflow-wrap: anywhere; }
  .recent-list button { text-align: left; }
</style>
