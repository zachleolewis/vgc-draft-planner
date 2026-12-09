<script lang="ts">
  import { publicProfile } from '../lib/profile.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import CoachRoster from './CoachRoster.svelte';
  import CoachPickOdds from './CoachPickOdds.svelte';
  import type { Snippet } from 'svelte';
  import type { DraftLens } from '../../shared/types.ts';
  import { store } from '../lib/state.svelte.ts';

  let { board, tabs, canGoBack, canGoForward, onBack, onForward }: {
    board: boolean;
    tabs: Snippet;
    canGoBack: boolean;
    canGoForward: boolean;
    onBack: () => void;
    onForward: () => void;
  } = $props();

  let nowMs = $state(Date.now());
  let openForecasts = $state<Record<string, boolean>>({});
  let scoutingGrid: HTMLDivElement | undefined = $state();

  let lastLeagueId = store.activeLeagueId;
  $effect(() => {
    const id = store.activeLeagueId;
    if (id === lastLeagueId) return;
    lastLeagueId = id;
    openForecasts = {};
  });

  function jumpToOnClock() {
    const card = scoutingGrid?.querySelector<HTMLElement>('.on-clock');
    if (!card || !scoutingGrid) return;
    const left = scoutingGrid.scrollLeft + card.getBoundingClientRect().left - scoutingGrid.getBoundingClientRect().left;
    scoutingGrid.scrollTo({ left });
    card.focus({ preventScroll: true });
  }

  const isPreDraft = $derived(store.draftState.mode === 'pre-draft');
  const coaches = $derived(store.draftState.coaches);
  const picks = $derived(store.draftState.picks);
  const done = $derived(
    !isPreDraft && coaches.length > 0 && picks.length === coaches.length * store.pickCount
  );
  const turn = $derived(store.currentTurn);

  const statusText = $derived(
    isPreDraft ? 'Pre-draft planning' : done ? 'Draft complete' : 'Draft live'
  );
  const statusLive = $derived(isPreDraft || !done);

  const currentCoachText = $derived(
    isPreDraft ? 'Planning mode' : turn ? coaches[turn.coachIndex]?.name ?? '—' : '—'
  );
  const currentPickText = $derived(
    isPreDraft
      ? 'Pre-draft'
      : turn
        ? `Round ${turn.round} · Pick ${picks.length + 1} of ${coaches.length * store.pickCount}`
        : done
          ? 'All picks recorded'
          : 'Draft not started'
  );

  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const budget = $derived(
    store.userCoach ? store.pointCap - store.spentFor(store.userCoach.id) : store.pointCap
  );
  const budgetPct = $derived(
    Math.max(0, Math.min(100, (budget / (store.pointCap || 1)) * 100))
  );
  const rosterCount = $derived(store.userRoster.length);

  const graceMs = $derived.by(() => {
    if (!store.draftState.completedAt) return null;
    const end = 24 * 60 * 60 * 1000 - (nowMs - new Date(store.draftState.completedAt).getTime());
    return Math.max(0, end);
  });
  const graceClockText = $derived.by(() => {
    if (graceMs == null) return '—';
    if (!graceMs) return 'Ended';
    const h = Math.floor(graceMs / 3600000);
    const m = Math.floor((graceMs % 3600000) / 60000);
    return `${h}h ${m}m`;
  });
  const graceSubText = $derived(
    graceMs == null
      ? 'Starts after final pick'
      : graceMs
        ? '24-hour post-draft window'
        : 'Grace window closed'
  );

  $effect(() => {
    if (!store.draftState.completedAt) return;
    nowMs = Date.now();
    const timer = setInterval(() => {
      nowMs = Date.now();
    }, 30000);
    return () => clearInterval(timer);
  });

  function toggleViewMode() {
    store.uiPrefs.viewMode = store.uiPrefs.viewMode === 'cards' ? 'table' : 'cards';
  }

  const scoutingCards = $derived.by(() => {
    if (isPreDraft) return [];
    const order = store.draftOrder;
    const rosters = store.rosters;
    return coaches.map((coach, index) => {
      const ids = rosters[coach.id] || [];
      const left = store.pointCap - store.spentFor(coach.id);
      const remainingPicks = store.pickCount - ids.length;
      const budgetStatus = store.budgetStatusFor(coach.id);
      const pointsPerPick = remainingPicks > 0 && budgetStatus !== 'unknown'
        ? (budgetStatus === 'estimated' ? '≈' : '') + (left / remainingPicks).toFixed(1)
        : null;
      const last = ids.length ? store.dataById.get(ids[ids.length - 1]) ?? null : null;
      const next = order.find(
        (x, orderIdx) => x.coachIndex === index && orderIdx >= picks.length
      );
      return {
        coach,
        index,
        ids,
        left,
        budgetStatus,
        remainingPicks,
        pointsPerPick,
        last,
        next,
        isYou: index === store.draftState.userIndex,
        onClock: turn?.coachIndex === index,
      };
    });
  });
</script>

<header class="topbar" class:off-board={!board}>
  <div class="header-identity">
    <label class="league-control">
      <span aria-hidden="true" class="league-prompt">&gt;_</span>
      <select aria-label="Switch league" class="btn small league-select" title={'Switch draft league: ' + store.currentLeague.name}
        disabled={!store.ready} value={store.activeLeagueId}
        onchange={(event) => {
          if (!store.switchLeague(event.currentTarget.value)) event.currentTarget.value = store.activeLeagueId;
        }}>
        <option value="">{store.defaultLeague.name.replace('Regulation ', '')}</option>
        {#each store.leagueSlots as slot (slot.id)}
          <option value={slot.id}>{slot.pack.name}{store.leagueSlots.some(other => other.id !== slot.id && other.pack.name === slot.pack.name) ? ' (' + slot.pack.pointCap + ' pts)' : ''}</option>
        {/each}
      </select>
    </label>
    <div id="draftStatus" class="status-pill" class:live={statusLive}>{statusText}</div>
  </div>
  <div class="planner-navigation">
    <nav class="navigation-history" aria-label="Navigation history">
      <button type="button" class="btn small" aria-label="Go back" title="Go back"
        aria-disabled={!canGoBack} onclick={() => { if (canGoBack) onBack(); }}>
        <span aria-hidden="true">&larr;</span>
      </button>
      <button type="button" class="btn small" aria-label="Go forward" title="Go forward"
        aria-disabled={!canGoForward} onclick={() => { if (canGoForward) onForward(); }}>
        <span aria-hidden="true">&rarr;</span>
      </button>
    </nav>
    {@render tabs()}
  </div>
  <div class="header-actions">
    <button
      class="btn small primary"
      class:hidden={!isPreDraft}
      id="startLive"
      type="button"
      onclick={() => {
        store.dialogs.setup = true;
      }}
    >
      Start live draft
    </button>
    <button
      class="btn small"
      class:hidden={isPreDraft}
      id="undoBtn"
      type="button"
      disabled={!picks.length || store.draftState.transactions.length > 0}
      onclick={() => store.undoPick()}
    >
      {picks.length ? 'Undo pick: ' + (store.dataById.get(picks.at(-1)?.pokemonId ?? '')?.n ?? picks.at(-1)?.pokemonId ?? 'last pick') : 'Undo pick'}
    </button>
    <button
      class="btn small"
      id="viewModeBtn"
      type="button"
      title="Toggle table / card view"
      onclick={toggleViewMode}
    >
      View: {store.uiPrefs.viewMode === 'cards' ? 'Cards' : 'Table'}
    </button>
    <button
      class="btn small"
      class:primary={store.uiPrefs.bigBoard}
      id="bigBoardBtn"
      type="button"
      title="Toggle Big Board role tiers"
      onclick={() => {
        store.uiPrefs.bigBoard = !store.uiPrefs.bigBoard;
      }}
    >
      Big Board
    </button>
    <label class="source-control" for="lensSelect">
      <span>Data source</span>
      <select
        id="lensSelect"
        class="btn small lens-select"
        aria-label="Data source"
        title="Switch competitive data source"
        value={store.evidenceLens || 'combined'}
        onchange={(e) => store.setLens(e.currentTarget.value as DraftLens)}
      >
        {#if !publicProfile}<option value="combined">Both sources</option>{/if}
        <option value="tournament">{publicProfile ? 'Tournament' : 'Tournament only'}</option>
        <option value="smogon">{publicProfile ? 'Historical' : 'Ranked only'}</option>
      </select>
    </label>
    <button
      class="btn small"
      id="settingsBtn"
      type="button"
      onclick={() => {
        store.dialogs.settings = true;
      }}
    >
      Settings
    </button>
  </div>
</header>

<div class="board-header" hidden={!board}>
<section class="draft-header" class:in-draft={!isPreDraft}>
  <div class="metric" class:on-clock-metric={!!turn}>
    <div class="label">On the clock</div>
    <div id="currentCoach" class="value" aria-live="polite">{currentCoachText}</div>
    <div id="currentPick" class="sub">{currentPickText}</div>
  </div>
  <div class="metric">
    <div class="label">Your budget</div>
    <div id="userBudget" class="value">{budgetStatus === 'unknown' ? 'Unknown' : (budgetStatus === 'estimated' ? '≈' : '') + budget}</div>
    <div id="userBudgetSub" class="sub">
      {rosterCount} / {store.pickCount} {isPreDraft ? 'planned' : 'picks'}
    </div>
    <div class="budget-track">
      <div id="budgetFill" class="budget-fill" style:width="{budgetStatus === 'unknown' ? 0 : budgetPct}%"></div>
    </div>
  </div>
  <div class="metric">
    <div class="label">Draft progress</div>
    <div id="draftProgress" class="value">
      {isPreDraft ? 'PRE' : `${picks.length} / ${coaches.length * store.pickCount}`}
    </div>
    <div id="draftProgressSub" class="sub">
      {isPreDraft
        ? 'No draft order set'
        : `${coaches.length} coaches · snake order`}
    </div>
  </div>
  <div id="graceMetric" class="metric" class:hidden={!store.draftState.completedAt}>
    <div class="label">Grace period</div>
    <div id="graceClock" class="value">{graceClockText}</div>
    <div id="graceSub" class="sub">{graceSubText}</div>
  </div>
</section>

<section id="scoutingSection" class="scouting" class:hidden={isPreDraft} aria-labelledby="scoutingTitle">
  <div class="scouting-head">
    <div>
      <h2 id="scoutingTitle">Coach scouting</h2>
      <span id="scoutingCount" class="muted">{coaches.length} coaches · Snake order</span>
    </div>
    {#if turn}
      <button type="button" class="btn small scout-jump" onclick={jumpToOnClock}>
        Find {currentCoachText}
      </button>
    {/if}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll this named region.) -->
  <div id="scoutingGrid" class="scouting-grid" role="region" aria-label="Coach cards" tabindex="0" bind:this={scoutingGrid}>
    {#each scoutingCards as card (card.coach.id)}
      <article class="scout-card" class:you={card.isYou} class:on-clock={card.onClock}
        aria-current={card.onClock ? 'step' : undefined} aria-label={card.coach.name}
        tabindex="-1" data-coach={card.coach.id}>
        <header class="scout-head">
          <span class="scout-seat" title="Draft seat">#{card.index + 1}</span>
          <h3 title={card.coach.name}>{card.coach.name}</h3>
        </header>
        <div class="scout-turn">
          {#if card.onClock}
            <span class="scout-status">On the clock</span>
          {:else if card.next}
            <span>Next: Round {card.next.round}</span>
          {:else}
            <span>Draft complete</span>
          {/if}
          {#if card.isYou && card.coach.name.trim().toLowerCase() !== 'you'}<span class="scout-you">You</span>{/if}
        </div>
        <dl class="scout-stats">
          <div><dt>Points left</dt><dd>{card.budgetStatus === 'unknown' ? 'Unknown' : (card.budgetStatus === 'estimated' ? '≈' : '') + card.left}</dd></div>
          <div><dt>Roster</dt><dd>{card.ids.length}<small>/{store.pickCount}</small></dd></div>
          <div class="scout-budget-rate">
            <dt title="Points left divided by picks left">Pts per pick left</dt>
            <dd class="scout-pick-budget">
              {#if card.pointsPerPick !== null}{card.pointsPerPick}
              {:else if card.remainingPicks <= 0}<span title="No picks left">—</span>
              {:else}Unknown{/if}
            </dd>
          </div>
        </dl>
        <div class="scout-last">
          {#if card.last}
            <SpriteIcon row={card.last} compact lazy />
            <div class="scout-last-label"><span>Latest pick</span><strong title={card.last.n}>{card.last.n}</strong></div>
          {:else}
            <span>No picks yet</span>
          {/if}
        </div>
        {#if card.ids.length}
          <details class="scout-detail scout-roster">
            <summary aria-label={'Roster for ' + card.coach.name}>Roster</summary>
            <CoachRoster ids={card.ids} />
          </details>
        {/if}
        {#if card.next}
          <details class="scout-detail scout-odds" bind:open={openForecasts[card.coach.id]}>
            <summary aria-label={'Next pick outlook for ' + card.coach.name}>Next pick odds</summary>
            {#if openForecasts[card.coach.id]}<CoachPickOdds coachId={card.coach.id} />{/if}
          </details>
        {/if}
      </article>
    {/each}
  </div>
</section>
</div>

<style>
  .topbar {
    --header-control-height: 36px;
    position: sticky;
    top: 0;
    z-index: 21;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
    padding: 6px var(--sp-3);
    background: var(--chrome-bg);
    border-bottom: 1px solid var(--line2);
  }
  .header-identity, .planner-navigation, .header-actions {
    display: flex;
    align-items: center;
    min-inline-size: 0;
  }
  .header-identity { flex-wrap: wrap; gap: 6px; }
  .league-control { display: inline-flex; gap: 5px; align-items: center; min-width: 0; max-width: 100%; }
  .league-prompt { color: var(--accent); }
  .league-select {
    inline-size: clamp(9rem, 13vw, 13rem);
    max-inline-size: 100%;
    min-inline-size: 0;
    min-block-size: var(--header-control-height);
    text-overflow: ellipsis;
  }
  .planner-navigation { gap: 8px; }
  .header-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 5px;
    margin-inline-start: auto;
  }
  .header-actions .btn {
    min-block-size: var(--header-control-height);
    max-inline-size: 100%;
    overflow-wrap: anywhere;
  }
  .off-board :is(#startLive,#undoBtn,#viewModeBtn,#bigBoardBtn,.source-control) { display: none; }
  .source-control {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    max-inline-size: 100%;
  }
  .lens-select { width: auto; min-inline-size: 0; }
  .navigation-history {
    display: flex;
    flex: none;
    gap: 4px;
  }
  .navigation-history .btn {
    min-block-size: var(--header-control-height);
    min-inline-size: var(--header-control-height);
    font-size: var(--fs-md);
    line-height: 1;
  }
  .navigation-history .btn[aria-disabled='true'] {
    background: var(--bg);
    border-color: var(--line2);
    color: var(--muted);
    cursor: default;
    opacity: .65;
  }
  @media (min-width: 1280px) and (max-width: 1600px) {
    .topbar {
      --header-tab-padding: .55rem;
      column-gap: 12px;
      font-size: .875rem;
    }
    .header-identity :is(.status-pill, .league-select), .header-actions .btn { font-size: inherit; }
    .league-select { inline-size: 10.5rem; }
    .source-control > span { display: none; }
  }
  @media (max-width: 760px) {
    .topbar { display: contents; }
    .header-identity, .planner-navigation, .header-actions {
      padding: 6px var(--sp-3);
      background: var(--chrome-bg);
    }
    .planner-navigation, .header-actions { border-bottom: 1px solid var(--line2); }
    .planner-navigation {
      position: sticky;
      top: 0;
      z-index: 21;
      align-items: flex-start;
      gap: 6px;
    }
    .header-actions { justify-content: flex-start; margin-inline-start: 0; }
    .header-actions :is(button, select) { scroll-margin-block-start: calc(var(--planner-chrome) + 4px); }
    #settingsBtn { margin-inline-start: auto; }
  }
</style>
