<script lang="ts">
  import { storageKey } from './lib/profile.ts';
  import { onMount, tick, untrack } from 'svelte';
  import { applyTheme, DARK_SCHEME_QUERY } from './lib/appearance.ts';
  import { store } from './lib/state.svelte.ts';
  import Header from './components/Header.svelte';
  import PoolTable from './components/PoolTable.svelte';
  import Inspector from './components/Inspector.svelte';
  import RoleChecklistPanel from './components/RoleChecklistPanel.svelte';
  import RosterPanel from './components/RosterPanel.svelte';
  import TransactionsPanel from './components/TransactionsPanel.svelte';
  import DraftPlanPanel from './components/DraftPlanPanel.svelte';
  import TargetsPanel from './components/TargetsPanel.svelte';
  import DraftHistoryPanel from './components/DraftHistoryPanel.svelte';
  import CompareTray from './components/CompareTray.svelte';
  import AssistantPanel from './components/AssistantPanel.svelte';
  import SetupDialog from './components/SetupDialog.svelte';
  import SettingsDialog from './components/SettingsDialog.svelte';
  import WikiDialog from './components/WikiDialog.svelte';
  import DraftFlowPanel from './components/DraftFlowPanel.svelte';
  import WorkspaceTabs from './components/WorkspaceTabs.svelte';
  import type { WorkspaceId } from './lib/workspaces.ts';

  const views = [
    { id: 'plan', label: 'Plan' },
    { id: 'roster', label: 'Roster' },
    { id: 'live', label: 'Live' },
    { id: 'history', label: 'History' },
  ] as const;
  let active = $state<(typeof views)[number]['id']>('plan');
  const live = $derived(store.draftState.mode === 'live');
  const shownViews = $derived(views.filter(view => live || (view.id !== 'live' && view.id !== 'history')));
  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const spent = $derived(store.userCoach ? store.spentFor(store.userCoach.id) : 0);
  let facetsOpen = $state(false);
  let workspaceId = $state<WorkspaceId>('board');
  let seen = $state<WorkspaceId[]>(['board']);
  let chrome: HTMLDivElement;
  let chromeHeight = $state(88);
  let topHeight = $state(42);
  const scrolls: Partial<Record<WorkspaceId, number>> = {};
  let scoutRole = $state('');
  let rosterView = $state<'list'|'six'>('list');
  let reviewToken = 0;
  let reviewSeed = $state<{id: string; pick: number; coachId: string; token: number} | null>(null);
  function reviewPick(id: string) {
    const turn = store.currentTurn;
    const coach = turn && store.draftState.coaches[turn.coachIndex];
    if (!coach) return;
    active = 'live';
    reviewSeed = { id, coachId: coach.id, pick: store.draftState.picks.length + 1, token: ++reviewToken };
  }


  function openWorkspace(id: WorkspaceId, focusTab = true) {
    const changed = workspaceId !== id;
    if (changed) scrolls[workspaceId] = window.scrollY;
    if (!seen.includes(id)) seen = [...seen, id];
    workspaceId = id;
    void tick().then(() => {
      if (workspaceId !== id) return;
      if (changed) window.scrollTo({ top: scrolls[id] ?? 0, behavior: 'instant' });
      if (focusTab) document.getElementById('workspace-tab-'+id)?.focus({ preventScroll: true });
    });
  }

  function openScout(role?: string) {
    if (role !== undefined) scoutRole = role;
    openWorkspace('shortlists');
  }

  type ReturnPoint = { workspace: WorkspaceId; focus: HTMLElement | null; scroll: number; label: string };
  const workspaceLabels: Record<WorkspaceId, string> = { board: 'Draft Board', shortlists: 'Roles', flow: 'Draft Flow', compare: 'Compare', wiki: 'Wiki' };
  let inspectorReturn = $state<ReturnPoint>();
  let wikiReturn = $state<ReturnPoint>();
  const outsideBoardFilters = $derived(Boolean(inspectorReturn && store.selectedRow &&
    !store.sortedFilteredRows.some(row => row.id === store.selectedRow?.id)));

  function currentLocation(label = workspaceLabels[workspaceId]): ReturnPoint {
    return { workspace: workspaceId, label, scroll: window.scrollY,
      focus: document.activeElement instanceof HTMLElement ? document.activeElement : null };
  }

  const stackedBoard = () => matchMedia('(max-width: 760px)').matches;
  const stickyInset = () => stackedBoard() ? chromeHeight - topHeight : chromeHeight;

  function reveal(element: HTMLElement, chromeInset = 0) {
    const inset = () => chromeInset
      ? Math.max(chromeInset, (document.getElementById('workspace-navigation')?.getBoundingClientRect().bottom ?? 0) + 4)
      : 0;
    const rect = element.getBoundingClientRect();
    if (rect.top < inset() || rect.top + Math.min(32, rect.height) > window.innerHeight) {
      element.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
      const nextTop = element.getBoundingClientRect().top;
      const nextInset = inset();
      if (nextTop < nextInset - 1) window.scrollBy({ top: nextTop - nextInset - 6, behavior: 'instant' });
    }
  }

  function returnTo(origin: ReturnPoint) {
    openWorkspace(origin.workspace, false);
    void tick().then(() => {
      if (workspaceId !== origin.workspace) return;
      window.scrollTo({ top: origin.scroll, behavior: 'instant' });
      if (origin.focus?.isConnected && !origin.focus.closest('[hidden]')) {
        origin.focus.focus({ preventScroll: true });
        reveal(origin.focus, stickyInset());
      } else document.getElementById('workspace-tab-' + origin.workspace)?.focus({ preventScroll: true });
    });
  }

  function revealInspector() {
    void tick().then(() => {
      if (workspaceId !== 'board') return;
      const inspector = document.getElementById('workspace-pick-inspector');
      if (!inspector) return;
      inspector.focus({ preventScroll: true });
      if (stackedBoard()) {
        const top = inspector.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - stickyInset() - 8, behavior: 'instant' });
        return;
      }
      // At intermediate widths the inspector sits near the document top but is not sticky.
      // Reveal from that stable starting point; the previous Board scroll is still stored.
      const css = getComputedStyle(inspector);
      const top = inspector.getBoundingClientRect().top;
      if (css.position !== 'sticky' && top + window.scrollY < window.innerHeight * .6 && top < chromeHeight) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else reveal(inspector, stickyInset());
    });
  }

  function openInspector(id: string) {
    if (workspaceId !== 'board') inspectorReturn = currentLocation();
    void store.selectMon(id);
    openWorkspace('board', false);
    revealInspector();
  }

  function selectBoardRow(id: string, row: HTMLElement) {
    if (!stackedBoard()) {
      inspectorReturn = undefined;
      void store.selectMon(id);
      return;
    }
    inspectorReturn = { ...currentLocation('Draft Board'), focus: row };
    openInspector(id);
  }

  $effect(() => {
    if (store.wikiRequest) untrack(() => {
      if (workspaceId !== 'wiki') {
        const fromInspector = document.activeElement?.closest('#workspace-pick-inspector');
        wikiReturn = currentLocation(workspaceId === 'board' && fromInspector && store.selectedRow
          ? store.selectedRow.n + ' on Draft Board' : workspaceLabels[workspaceId]);
      }
      openWorkspace('wiki', false);
    });
  });

  type Rail = 'left' | 'right';
  const WIDTH_KEY = storageKey('vgc-draft-rail-widths-v1');
  const MIN_BOARD = 360;
  const MIN = { left: 244, right: 300 };
  const MAX = { left: 540, right: 620 };
  const clamp = (n: number, min: number, max: number) => Math.round(Math.min(Math.max(n, min), Math.max(min, max)));
  let workspace: HTMLElement;
  let viewport = $state(0);
  let span = $state(0);
  let saved = $state<Partial<Record<Rail, number>>>({});
  let drag: { rail: Rail; x: number; size: number; id: number } | null = null;
  const budget = $derived(Math.max(0, span - 30 - MIN_BOARD));
  const leftDefault = $derived(clamp(viewport * .2, MIN.left, 355));
  const rightDefault = $derived(clamp(viewport * .3, MIN.right, MAX.right));
  const leftWidth = $derived(clamp(saved.left ?? leftDefault, MIN.left, Math.min(MAX.left, budget - MIN.right)));
  const rightWidth = $derived(clamp(saved.right ?? rightDefault, MIN.right, Math.min(MAX.right, budget - leftWidth)));
  const leftMax = $derived(Math.max(MIN.left, Math.min(MAX.left, budget - rightWidth)));
  const rightMax = $derived(Math.max(MIN.right, Math.min(MAX.right, budget - leftWidth)));
  const comparisonCount = $derived(store.draftState.compareIds.length);
  onMount(() => {
    void store.initPlanner().catch(() => {});
    try {
      const local = JSON.parse(localStorage.getItem(WIDTH_KEY) || '{}');
      for (const rail of ['left', 'right'] as const) {
        if (typeof local?.[rail] === 'number' && Number.isFinite(local[rail])) saved[rail] = local[rail];
      }
    } catch { /* Widths default if storage is unavailable. */ }
    function measure() {
      viewport = window.innerWidth;
      topHeight = Math.ceil(chrome.querySelector('.topbar')?.getBoundingClientRect().height ?? 0);
      chromeHeight = topHeight + Math.ceil(chrome.querySelector('.workspaces')?.getBoundingClientRect().height ?? 0);
      if (!workspace.clientWidth) return;
      const css = getComputedStyle(workspace);
      span = workspace.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    }
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(workspace);
    const topbar = chrome.querySelector('.topbar');
    const tabbar = chrome.querySelector('.workspaces');
    if (topbar) observer.observe(topbar);
    if (tabbar) observer.observe(tabbar);
    return () => observer.disconnect();
  });
  let lastMode: 'pre-draft' | 'live' = 'pre-draft';
  $effect(() => {
    const mode = store.draftState.mode;
    if (lastMode !== mode) active = mode === 'live' ? 'live' : 'plan';
    lastMode = mode;
  });

  function resize(rail: Rail, desired: number) {
    const limit = rail === 'left' ? leftMax : rightMax;
    saved = { ...saved, [rail]: clamp(desired, MIN[rail], limit) };
  }

  function persistWidths() {
    try { localStorage.setItem(WIDTH_KEY, JSON.stringify(saved)); } catch { /* Optional persistence. */ }
  }

  function startDrag(e: PointerEvent, rail: Rail) {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { rail, x: e.clientX, size: rail === 'left' ? leftWidth : rightWidth, id: e.pointerId };
  }

  function dragMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    resize(drag.rail, drag.size + (e.clientX - drag.x) * (drag.rail === 'left' ? 1 : -1));
  }

  function dragEnd(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    persistWidths();
  }

  function resizeKey(e: KeyboardEvent, rail: Rail) {
    if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const current = rail === 'left' ? leftWidth : rightWidth;
    const max = rail === 'left' ? leftMax : rightMax;
    const delta = (e.key === 'ArrowRight' ? 20 : -20) * (rail === 'left' ? 1 : -1);
    resize(rail, e.key === 'Home' ? MIN[rail] : e.key === 'End' ? max : current + delta);
    persistWidths();
  }

  $effect(() => {
    const theme = store.uiPrefs.theme;
    const scheme = matchMedia(DARK_SCHEME_QUERY);
    const sync = () => applyTheme(theme, scheme.matches);
    sync();
    if (theme === 'system') {
      scheme.addEventListener('change', sync);
      return () => scheme.removeEventListener('change', sync);
    }
  });

  $effect(() => {
    document.documentElement.classList.toggle('crt-enabled', store.uiPrefs.crt);
    document.body.classList.toggle('view-cards', store.uiPrefs.viewMode === 'cards');
  });

  function resetLayout() {
    store.resetPanelLayout();
    saved = {};
    persistWidths();
    active = live ? 'live' : 'plan';
  }

  function onKey(e: KeyboardEvent) {
    const target = e.target instanceof Element ? e.target : null;
    if (workspaceId!=='board' || e.defaultPrevented || e.isComposing || target?.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=tablist]') || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      facetsOpen = false;
      void store.selectMon(null);
    } else if (e.key === '/') {
      e.preventDefault();
      document.getElementById('search')?.focus();
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      facetsOpen = !facetsOpen;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="planner-app" style:--planner-chrome={chromeHeight+'px'} style:--planner-top={topHeight+'px'}>
<div class="planner-chrome" bind:this={chrome}>
  <Header board={workspaceId==='board'}>
    {#snippet tabs()}<WorkspaceTabs active={workspaceId} compareCount={comparisonCount} onSelect={openWorkspace} />{/snippet}
  </Header>
</div>

<div id="workspace-panel-board" role="tabpanel" aria-labelledby="workspace-tab-board" hidden={workspaceId!=='board'}>

<main class="layout draft-workspace" bind:this={workspace}
  style:--workspace-left={span ? leftWidth + 'px' : undefined}
  style:--workspace-right={span ? rightWidth + 'px' : undefined}>
  <aside class="panel workspace-inspector" data-panel-id="inspector" id="workspace-pick-inspector" aria-label="Pick inspector" tabindex="-1">
    <div class="panel-head">
      <h2 class="panel-title">Pick inspector</h2>
      <span id="selectedConfidence" class="muted">{store.selectedRow?.cf || '-'}</span>
    </div>
    <div class="panel-body">
      {#if inspectorReturn}
        <button type="button" class="btn small context-return" onclick={() => { if (inspectorReturn) returnTo(inspectorReturn); inspectorReturn = undefined; }}>Back to {inspectorReturn.label}</button>
      {/if}
      {#if outsideBoardFilters}<p class="muted context-return">This Pokémon is hidden by Board filters.</p>{/if}
      <Inspector onOpenScout={openScout} onReviewPick={reviewPick} />
    </div>
  </aside>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions,a11y_no_noninteractive_tabindex -->
  <div class="rail-resizer workspace-resizer" id="inspectorResizer" role="separator"
    aria-orientation="vertical" aria-label="Resize Pick inspector" aria-controls="workspace-pick-inspector"
    aria-valuemin={MIN.left} aria-valuemax={leftMax} aria-valuenow={leftWidth} tabindex="0"
    onpointerdown={(e) => startDrag(e, 'left')} onpointermove={dragMove}
    onpointerup={dragEnd} onpointercancel={dragEnd} onlostpointercapture={dragEnd}
    onkeydown={(e) => resizeKey(e, 'left')}></div>

  <section class="panel workspace-board" data-panel-id="board" aria-label="Draft board tools">
    <div class="panel-head">
      <h2 class="panel-title">Draft board</h2>
      <div class="board-tools">
        <a class="btn small workbench-jump" href="#workspace-analysis">Draft tools ↓</a>
      </div>
    </div>
    <PoolTable bind:facetsOpen onSelectRow={selectBoardRow} />
  </section>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions,a11y_no_noninteractive_tabindex -->
  <div class="rail-resizer workspace-resizer" id="railResizer" role="separator"
    aria-orientation="vertical" aria-label="Resize analysis panel" aria-controls="workspace-analysis"
    aria-valuemin={MIN.right} aria-valuemax={rightMax} aria-valuenow={rightWidth} tabindex="0"
    onpointerdown={(e) => startDrag(e, 'right')} onpointermove={dragMove}
    onpointerup={dragEnd} onpointercancel={dragEnd} onlostpointercapture={dragEnd}
    onkeydown={(e) => resizeKey(e, 'right')}></div>

  <aside class="panel workspace-tools" id="workspace-analysis" aria-label="Draft workspace" tabindex="-1">
    <div class="panel-head workbench-head">
      <h2 class="panel-title">Draft workspace</h2>
      <span class="muted">{budgetStatus === 'unknown' ? 'Budget unavailable' : (budgetStatus === 'estimated' ? '≈' : '') + (store.pointCap - spent) + 'p left'} · <span id="rosterCount">{store.userRoster.length} / {store.pickCount}</span> picks</span>
    </div>
    <nav class="workspace-views" aria-label="Draft workspace views">
      {#each shownViews as view (view.id)}
        <button type="button" class="btn small" aria-pressed={active === view.id}
          aria-controls="workspace-view" onclick={() => { active = view.id; }}>
          {view.label}
        </button>
      {/each}
    </nav>
    <section class="panel-body workspace-view" id="workspace-view" aria-label={views.find((view) => view.id === active)?.label}>
      {#if active === 'plan'}
        <DraftPlanPanel onBattleSix={() => { rosterView = 'six'; active = 'roster'; }} />
      {:else if active === 'roster'}
        <h3 class="roster-heading">{!live ? 'Planning roster' : store.draftState.transactions.length ? 'Current roster' : 'Drafted roster'}</h3>
        <div class="roster-tools" role="group" aria-label="Roster views">
          <button class="btn small" type="button" aria-pressed={rosterView==='list'} onclick={() => rosterView='list'}>Roster list</button>
          <button class="btn small" type="button" aria-pressed={rosterView==='six'} onclick={() => rosterView='six'}>Battle six</button>
        </div>
        {#if rosterView === 'six'}<RoleChecklistPanel section="battleSix" />
        {:else}
          <RosterPanel />
          <button class="btn small context-return" type="button" onclick={() => store.exportRosterAsCsv()}>Export roster CSV</button>
          {#if live && store.draftState.completedAt}<TransactionsPanel />{/if}
        {/if}
      {:else if active === 'live'}<AssistantPanel onHistory={() => active = 'history'} {reviewSeed} onConsumeReview={() => reviewSeed=null} onInspect={openInspector} />
      {:else}<DraftHistoryPanel onInspect={openInspector} />
      {/if}
    </section>
  </aside>
</main>

<footer class="shortcut-bar">
  <span class="keycap">[ / ]</span> search ·
  <span class="keycap">[ f ]</span> filters ·
  <span class="keycap">[ 0-9 ]</span> views ·
  <span class="keycap">[ ESC ]</span> clear selection ·
  <span role="status">{store.draftSaveStatus === 'error' ? 'Draft not saved locally' : store.draftSaveStatus === 'saved' ? 'Draft saved locally' : 'Local draft storage'}</span> · data snapshot <span id="generatedSnapshot">{store.generated ?? ''}</span>
</footer>

</div>

<main class="tool-zone" hidden={workspaceId==='board'}>
  <div class="tool-panel flow-content flow-map-content" id="workspace-panel-flow" role="tabpanel"
    aria-labelledby="workspace-tab-flow" hidden={workspaceId!=='flow'}>
    {#if seen.includes('flow')}<DraftFlowPanel />{/if}
  </div>
  <div class="tool-panel shortlist-content" id="workspace-panel-shortlists" role="tabpanel"
    aria-labelledby="workspace-tab-shortlists" hidden={workspaceId!=='shortlists'}>
    {#if seen.includes('shortlists')}
      <TargetsPanel wide bind:queue={scoutRole} onInspect={openInspector} />
    {/if}
  </div>
  <div class="tool-panel compare-content" id="workspace-panel-compare" role="tabpanel"
    aria-labelledby="workspace-tab-compare" hidden={workspaceId!=='compare'}>
    {#if seen.includes('compare')}
      <CompareTray onInspect={openInspector} />
    {/if}
  </div>
  <div class="tool-panel reference-content" id="workspace-panel-wiki" role="tabpanel"
    aria-labelledby="workspace-tab-wiki" hidden={workspaceId!=='wiki'}>
    {#if workspaceId === 'wiki' && wikiReturn}
      <div class="wiki-return">
        <button type="button" class="btn small" onclick={() => { if (wikiReturn) returnTo(wikiReturn); wikiReturn = undefined; }}>Back to {wikiReturn.label}</button>
      </div>
    {/if}
    {#if seen.includes('wiki')}<WikiDialog onInspect={openInspector} />{/if}
  </div>
</main>
</div>

<SetupDialog />
<SettingsDialog onResetLayout={resetLayout} />
<div id="toast" class="toast" class:hidden={!store.toastState.visible} class:bad={store.toastState.bad}
  role="status" aria-live="polite">{store.toastState.message}</div>

<style>
  .layout.draft-workspace {
    grid-template-columns: var(--workspace-left, clamp(244px, 20vw, 355px)) 14px minmax(360px, 1fr) 16px var(--workspace-right, clamp(300px, 30vw, 620px));
    column-gap: 0;
    padding-inline: var(--workspace-gutter);
  }
  .workspace-resizer { width: 100%; border-left: 0; justify-self: stretch; background: linear-gradient(var(--line), var(--line)) center / 1px 100% no-repeat; touch-action: none; }
  .workspace-resizer:is(:hover, :focus-visible) { border-left: 0; background-image: linear-gradient(var(--sel), var(--sel)); }
  .panel-title { margin: 0; font-size: inherit; }
  .panel-head { justify-content: space-between; }
  .workspace-inspector, .workspace-tools, .workspace-board, .workspace-view { min-width: 0; }
  .workspace-inspector { container: pick-inspector / inline-size; }
  .workspace-view { overflow-x: auto; }
  .workbench-head { flex-wrap: wrap; gap: .2rem .5rem; }
  .workbench-head .panel-title { flex: 0 0 auto; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
  .workbench-head span { white-space: normal; }
  .workspace-views {
    display: flex; flex-wrap: wrap; gap: 4px; padding: 6px;
    border-bottom: 1px solid var(--line2);
  }
  .workspace-views button[aria-pressed="true"] {
    color: var(--sel); border-color: var(--sel); background: var(--panel2);
  }
  .workbench-jump { display: none; }
  .roster-tools { display: flex; flex-wrap: wrap; gap: .45rem; margin: .45rem 0; align-items: center; }
  .context-return { margin: 0 0 .55rem; }
  .wiki-return { padding: var(--sp-2) var(--sp-3) 0; }
  .roster-heading { color: var(--accent); margin: .2rem 0 .55rem; }
  .board-tools { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
  .planner-chrome { display: contents; }
  .planner-chrome :global(.topbar) { z-index: 21; }
  .planner-chrome :global(.workspaces) { position: sticky; top: var(--planner-top, 42px); z-index: 20; }
  .planner-app {
    min-inline-size: 0;
    --workspace-gutter: clamp(var(--sp-2), 1.15vw, var(--sp-4));
  }
  .tool-zone { min-width: 0; }
  .tool-panel { min-width: 0; }
  .tool-panel[hidden] { display: none; }
  .flow-content, .shortlist-content, .compare-content { padding: var(--sp-3) var(--workspace-gutter); }
  .tool-panel.reference-content:not([hidden]) { display: flex; flex-direction: column; min-height: calc(100dvh - var(--planner-chrome)); }
  #workspace-pick-inspector, #workspace-analysis { scroll-margin-top: calc(var(--planner-chrome) + .4rem); }
  @media (min-width: 961px) and (min-height: 650px) {
    .flow-map-content:not([hidden]) { display: flex; height: calc(100dvh - var(--planner-chrome)); overflow: hidden; }
    .flow-map-content > :global(.draft-flow) { flex: 1; min-height: 0; }
  }
  @media (min-width: 761px) and (min-height: 570px) {
    .tool-panel.reference-content:not([hidden]) { height: calc(100dvh - var(--planner-chrome)); }
  }
  @media (max-width: 760px) {
    .planner-chrome :global(.workspaces) { top: 0; }
    .flow-content, .shortlist-content, .compare-content { padding-block: var(--sp-2); }
  }

  @media (min-width: 1161px) {
    .workspace-inspector, .workspace-tools { position: sticky; top: calc(var(--planner-chrome) + 6px); max-height: calc(100dvh - var(--planner-chrome) - 14px); }
    .workspace-inspector { overflow: auto; }
    .workspace-tools { display: flex; flex-direction: column; max-height: calc(100dvh - var(--planner-chrome) - 60px); }
    .workspace-tools > :is(.panel-head, .workspace-views) { flex-shrink: 0; }
    .workspace-view { overflow-y: auto; min-height: 0; overscroll-behavior-y: contain; }
  }
  @media (max-width: 1160px) {
    .layout.draft-workspace { grid-template-columns: minmax(225px, 1fr) minmax(0, 2fr); column-gap: var(--sp-3); }
    .workspace-resizer { display: none; }
    .workspace-tools { grid-column: 1 / -1; }
    .workbench-jump { display: inline-flex; }
  }
  @media (max-width: 760px) {
    .layout.draft-workspace { grid-template-columns: minmax(0, 1fr); }
    .workspace-board { grid-row: 1; }
    .workspace-board > .panel-head { flex-wrap: wrap; }
    .workspace-board > .panel-head > .panel-title {
      flex: 1 0 auto;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .workspace-board > .panel-head .board-tools { min-width: 0; }
    .workspace-inspector { grid-row: 2; }
    #workspace-pick-inspector { scroll-margin-top: calc(var(--planner-chrome) - var(--planner-top) + .4rem); }
  }
</style>
