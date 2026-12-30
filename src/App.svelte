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
  import CompareTray, { type CompareView } from './components/CompareTray.svelte';
  import AssistantPanel from './components/AssistantPanel.svelte';
  import SetupDialog from './components/SetupDialog.svelte';
  import SettingsDialog from './components/SettingsDialog.svelte';
  import WikiDialog, { type WikiNavigationLocation } from './components/WikiDialog.svelte';
  import DraftFlowPanel from './components/DraftFlowPanel.svelte';
  import WorkspaceTabs from './components/WorkspaceTabs.svelte';
  import MatchPrep from './components/MatchPrep.svelte';
  import { isBetaWorkspace, WORKSPACES, type WorkspaceId } from './lib/workspaces.ts';

  const betaKey = storageKey('vgc-draft-beta-v1');
  let betaEnabled = $state(readBetaPreference());
  let fixtureRequest = $state<{ league: string; id: string; version: number }>();
  let notebook = $state.raw<Promise<typeof import('./components/MatchNotebook.svelte')> | null>(null);
  let typeQuiz = $state.raw<Promise<typeof import('./components/TypeChartQuiz.svelte')> | null>(null);

  function readBetaPreference() {
    try { return localStorage.getItem(betaKey) === 'on'; } catch { return false; }
  }

  function setBeta(enabled: boolean) {
    betaEnabled = enabled;
    try {
      if (enabled) localStorage.setItem(betaKey, 'on');
      else localStorage.removeItem(betaKey);
    } catch { /* Use the setting for this session. */ }
    if (!enabled) {
      back = back.filter(entry => !isBetaWorkspace(entry.destination.workspace));
      forward = forward.filter(entry => !isBetaWorkspace(entry.destination.workspace));
      if (isBetaWorkspace(workspaceId)) showWorkspace('prep');
    }
  }

  const views = [
    { id: 'plan', label: 'Plan' },
    { id: 'roster', label: 'Roster' },
    { id: 'live', label: 'Live' },
    { id: 'history', label: 'History' },
  ] as const;
  type BoardView = (typeof views)[number]['id'];
  type RosterView = 'list' | 'six';
  let active = $state<BoardView>('plan');
  const live = $derived(store.draftState.mode === 'live');
  const shownViews = $derived(views.filter(view => live || (view.id !== 'live' && view.id !== 'history')));
  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const spent = $derived(store.userCoach ? store.spentFor(store.userCoach.id) : 0);
  let facetsOpen = $state(false);
  let workspaceId = $state<WorkspaceId>('board');
  let seen = $state<WorkspaceId[]>(['board']);
  let chrome: HTMLDivElement;
  let chromeHeight = $state(49);
  const scrolls: Partial<Record<WorkspaceId, number>> = {};
  let scoutRole = $state('');
  let compareView = $state<CompareView>('stats');
  let rosterView = $state<RosterView>('list');
  let historyCoach = $state('');
  let historyVersion = $state(0);
  function editCoachRoster(id: string) {
    historyCoach = id;
    historyVersion++;
    openBoardView('history');
    void tick().then(() => document.getElementById('draft-history-heading')?.focus());
  }
  let reviewToken = 0;
  let reviewSeed = $state<{id: string; pick: number; coachId: string; token: number} | null>(null);
  function reviewPick(id: string) {
    const turn = store.currentTurn;
    const coach = turn && store.draftState.coaches[turn.coachIndex];
    if (!coach) return;
    openBoardView('live');
    reviewSeed = { id, coachId: coach.id, pick: store.turnCursor + 1, token: ++reviewToken };
  }


  function showWorkspace(id: WorkspaceId, focusTab = false, restoreScroll = true) {
    if (id === 'beta') {
      if (!betaEnabled) return;
      notebook ??= import('./components/MatchNotebook.svelte');
    } else if (id === 'typeQuiz') {
      if (!betaEnabled) return;
      typeQuiz ??= import('./components/TypeChartQuiz.svelte');
    }
    const changed = workspaceId !== id;
    if (changed) scrolls[workspaceId] = window.scrollY;
    if (!seen.includes(id)) seen = [...seen, id];
    workspaceId = id;
    const revision = navigationRevision;
    void tick().then(() => {
      if (workspaceId !== id || revision !== navigationRevision) return;
      if (changed && restoreScroll) window.scrollTo({ top: scrolls[id] ?? 0, behavior: 'instant' });
      if (focusTab) document.getElementById('workspace-tab-'+id)?.focus({ preventScroll: true });
    });
  }

  function openWorkspace(id: WorkspaceId) {
    if (isBetaWorkspace(id) && !betaEnabled) return;
    if (workspaceId !== id) recordLocation();
    showWorkspace(id, true);
  }

  function openBetaFixture(id: string) {
    if (!betaEnabled) return;
    fixtureRequest = { league: store.activeLeagueId, id, version: (fixtureRequest?.version ?? 0) + 1 };
    openWorkspace('beta');
  }

  function openScout(role?: string) {
    if (workspaceId !== 'shortlists' || (role !== undefined && role !== scoutRole)) recordLocation();
    if (role !== undefined) scoutRole = role;
    showWorkspace('shortlists', true);
  }

  function openBoardView(view: BoardView, roster = rosterView) {
    if (active === view && (view !== 'roster' || rosterView === roster)) return;
    recordLocation();
    rosterView = roster;
    active = view;
  }

  type ReturnTarget = {
    location: NavigationDestination;
    label: string;
    focus: HTMLElement | null;
    focusMatch?: { selector: string; index: number };
  };
  type ReturnPoint = ReturnTarget & { previous?: ReturnTarget };
  const workspaceLabels = WORKSPACES;
  let inspectorReturn = $state.raw<ReturnPoint>();
  let wikiReturn = $state.raw<ReturnPoint>();
  const outsideBoardFilters = $derived(Boolean(inspectorReturn && store.selectedRow &&
    !store.sortedFilteredRows.some(row => row.id === store.selectedRow?.id)));
  let inspectorPane: HTMLElement;
  let workbenchPane: HTMLElement;

  type NavigationDestination = { scroll: number } & (
    | { workspace: 'board'; view: BoardView; roster: RosterView; pokemon: string | null;
        inspectorScroll: number; workbenchScroll: { top: number; left: number } }
    | { workspace: 'shortlists'; role: string }
    | { workspace: 'wiki'; article?: WikiNavigationLocation }
    | { workspace: 'compare'; view: CompareView }
    | { workspace: 'flow' | 'prep' | 'beta' | 'typeQuiz' }
  );
  type NavigationLocation = { destination: NavigationDestination; origin?: ReturnPoint };
  const historyLimit = 50;
  let back = $state.raw<NavigationLocation[]>([]);
  let forward = $state.raw<NavigationLocation[]>([]);
  let navigationRevision = 0;
  let wiki: ReturnType<typeof WikiDialog> | undefined = $state();

  function captureDestination(article?: WikiNavigationLocation): NavigationDestination {
    const scroll = window.scrollY;
    switch (workspaceId) {
      case 'board':
        return { workspace: 'board', scroll, view: active, roster: rosterView,
          pokemon: store.draftState.selectedId ?? null,
          inspectorScroll: inspectorPane.scrollTop,
          workbenchScroll: { top: workbenchPane.scrollTop, left: workbenchPane.scrollLeft } };
      case 'shortlists':
        return { workspace: 'shortlists', scroll, role: scoutRole };
      case 'wiki':
        return { workspace: 'wiki', scroll, article: article ?? wiki?.getNavigationLocation() };
      case 'compare':
        return { workspace: 'compare', scroll, view: compareView };
      default:
        return { workspace: workspaceId, scroll };
    }
  }

  function currentOrigin() {
    if (workspaceId === 'board') return inspectorReturn;
    if (workspaceId === 'wiki') return wikiReturn;
  }

  function captureLocation(article?: WikiNavigationLocation): NavigationLocation {
    return { destination: captureDestination(article), origin: currentOrigin() };
  }

  function recordLocation(article?: WikiNavigationLocation) {
    back = [...back.slice(1 - historyLimit), captureLocation(article)];
    forward = [];
    navigationRevision++;
  }

  function navigateHistory(direction: 'back' | 'forward') {
    const target = (direction === 'back' ? back : forward).at(-1);
    if (!target) return;
    const current = captureLocation();
    if (direction === 'back') {
      back = back.slice(0, -1);
      forward = [...forward, current];
    } else {
      forward = forward.slice(0, -1);
      back = [...back, current];
    }
    restoreLocation(target.destination, target.origin);
  }

  function restoreLocation(target: NavigationDestination, origin?: ReturnPoint, returnFocus?: ReturnTarget) {
    if (isBetaWorkspace(target.workspace) && !betaEnabled) return;
    const revision = ++navigationRevision;
    showWorkspace(target.workspace, false, false);
    if (target.workspace === 'board') {
      active = shownViews.some(view => view.id === target.view) ? target.view : 'plan';
      rosterView = target.roster;
      inspectorReturn = origin;
      const pokemon = target.pokemon && store.dataById.has(target.pokemon) ? target.pokemon : null;
      if (store.draftState.selectedId !== pokemon) {
        void store.selectMon(pokemon, { recordNavigation: false });
      }
    } else if (target.workspace === 'shortlists') {
      scoutRole = target.role;
    } else if (target.workspace === 'compare') {
      compareView = target.view;
    } else if (target.workspace === 'wiki') {
      wikiReturn = origin;
      if (target.article) void wiki?.restoreNavigationLocation(target.article);
    }
    void tick().then(() => {
      if (revision !== navigationRevision) return;
      window.scrollTo({ top: target.scroll, behavior: 'instant' });
      if (target.workspace === 'board') {
        inspectorPane.scrollTop = target.inspectorScroll;
        workbenchPane.scrollTo(target.workbenchScroll);
      }
      if (returnFocus) focusReturnTarget(returnFocus);
    });
  }

  function currentReturnPoint(label: string = workspaceLabels[workspaceId]): ReturnPoint {
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const point: ReturnPoint = { location: captureDestination(), label, focus };
    const origin = currentOrigin();
    if (origin) {
      // Keep the immediate previous return without storing an unbounded chain.
      point.previous = { location: origin.location, label: origin.label, focus: origin.focus, focusMatch: origin.focusMatch };
    }
    const kind = focus?.dataset.wikiKind;
    const key = focus?.dataset.wikiKey;
    if (kind && key && focus && inspectorPane.contains(focus)) {
      const selector = `button[data-wiki-kind="${CSS.escape(kind)}"][data-wiki-key="${CSS.escape(key)}"]`;
      const index = [...inspectorPane.querySelectorAll(selector)].indexOf(focus);
      if (index >= 0) point.focusMatch = { selector, index };
    }
    return point;
  }

  const stackedBoard = () => matchMedia('(max-width: 760px)').matches;
  const stickyChrome = () => chrome.querySelector(stackedBoard() ? '.planner-navigation' : '.topbar');

  function reveal(element: HTMLElement) {
    const inset = () => Math.max(chromeHeight, stickyChrome()?.getBoundingClientRect().bottom ?? 0) + 4;
    const rect = element.getBoundingClientRect();
    if (rect.top < inset() || rect.top + Math.min(32, rect.height) > window.innerHeight) {
      element.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
      const nextTop = element.getBoundingClientRect().top;
      const nextInset = inset();
      if (nextTop < nextInset - 1) window.scrollBy({ top: nextTop - nextInset - 6, behavior: 'instant' });
    }
  }

  function focusReturnTarget(origin: ReturnTarget) {
    let focus = origin.focus;
    if (!focus?.isConnected && origin.focusMatch) {
      focus = inspectorPane.querySelectorAll<HTMLElement>(origin.focusMatch.selector)[origin.focusMatch.index] ?? null;
    }
    if (focus?.isConnected && !focus.closest('[hidden]')) {
      focus.focus({ preventScroll: true });
      reveal(focus);
    } else document.getElementById('workspace-tab-' + origin.location.workspace)?.focus({ preventScroll: true });
  }

  function returnTo(origin: ReturnPoint) {
    recordLocation();
    if (workspaceId === 'board') inspectorReturn = undefined;
    if (workspaceId === 'wiki') wikiReturn = undefined;
    restoreLocation(origin.location, origin.previous, origin);
  }

  function revealInspector() {
    const revision = navigationRevision;
    void tick().then(() => {
      if (workspaceId !== 'board' || revision !== navigationRevision) return;
      const inspector = document.getElementById('workspace-pick-inspector');
      if (!inspector) return;
      inspector.focus({ preventScroll: true });
      if (stackedBoard()) {
        const top = inspector.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - chromeHeight - 8, behavior: 'instant' });
        return;
      }
      // At intermediate widths the inspector sits near the document top but is not sticky.
      // Reveal from that stable starting point; the previous Board scroll is still stored.
      const css = getComputedStyle(inspector);
      const top = inspector.getBoundingClientRect().top;
      if (css.position !== 'sticky' && top + window.scrollY < window.innerHeight * .6 && top < chromeHeight) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else reveal(inspector);
    });
  }

  function openInspector(id: string) {
    if (workspaceId !== 'board' || id !== store.draftState.selectedId) recordLocation();
    if (workspaceId !== 'board') inspectorReturn = currentReturnPoint();
    void store.selectMon(id, { recordNavigation: false });
    showWorkspace('board');
    revealInspector();
  }

  function selectBoardRow(id: string, row: HTMLElement) {
    const stacked = stackedBoard();
    if (stacked || id !== store.draftState.selectedId) recordLocation();
    void store.selectMon(id, { recordNavigation: false });
    if (!stacked) {
      inspectorReturn = undefined;
      return;
    }
    inspectorReturn = { location: captureDestination(), label: 'Draft Board', focus: row };
    revealInspector();
  }

  $effect(() => {
    const request = store.wikiRequest;
    if (request) untrack(() => {
      const switchedWorkspace = workspaceId !== 'wiki';
      if (switchedWorkspace) {
        recordLocation();
        const fromInspector = document.activeElement?.closest('#workspace-pick-inspector');
        wikiReturn = currentReturnPoint(workspaceId === 'board' && fromInspector && store.selectedRow
          ? store.selectedRow.n + ' on Draft Board' : workspaceLabels[workspaceId]);
        showWorkspace('wiki');
      }
      const revision = navigationRevision;
      void tick().then(() => {
        if (workspaceId === 'wiki' && revision === navigationRevision && store.wikiRequest === request) {
          wiki?.openReference(request.kind, request.key, !switchedWorkspace);
        }
      });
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
    const unsubscribe = store.onInspectorSelect(() => { if (workspaceId === 'board') recordLocation(); });
    void store.initPlanner().catch(() => {});
    try {
      const local = JSON.parse(localStorage.getItem(WIDTH_KEY) || '{}');
      for (const rail of ['left', 'right'] as const) {
        if (typeof local?.[rail] === 'number' && Number.isFinite(local[rail])) saved[rail] = local[rail];
      }
    } catch { /* Widths default if storage is unavailable. */ }
    function measure() {
      viewport = window.innerWidth;
      chromeHeight = Math.ceil(stickyChrome()?.getBoundingClientRect().height ?? 0);
      if (!workspace.clientWidth) return;
      const css = getComputedStyle(workspace);
      span = workspace.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    }
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(workspace);
    const topbar = chrome.querySelector('.topbar');
    const navigation = chrome.querySelector('.planner-navigation');
    if (topbar) observer.observe(topbar);
    if (navigation) observer.observe(navigation);
    return () => { unsubscribe(); observer.disconnect(); };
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

  let lastLeagueId = store.activeLeagueId;
  $effect(() => {
    const id = store.activeLeagueId;
    if (id === lastLeagueId) return;
    lastLeagueId = id;
    navigationRevision++;
    back = [];
    forward = [];
    inspectorReturn = undefined;
    wikiReturn = undefined;
    reviewSeed = null;
    scoutRole = '';
  });

  $effect(() => {
    const theme = store.uiPrefs.theme;
    const scheme = matchMedia(DARK_SCHEME_QUERY);
    const sprite = store.uiPrefs.spriteTheme;
    const sync = () => applyTheme(theme, scheme.matches, sprite);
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

<div class="planner-app" style:--planner-chrome={chromeHeight+'px'}>
<div class="planner-chrome" bind:this={chrome}>
  <Header board={workspaceId==='board'} canGoBack={back.length > 0} canGoForward={forward.length > 0}
    onEditCoach={editCoachRoster} onBack={() => navigateHistory('back')} onForward={() => navigateHistory('forward')}>
    {#snippet tabs()}<WorkspaceTabs active={workspaceId} compareCount={comparisonCount} {betaEnabled} onSelect={openWorkspace} />{/snippet}
  </Header>
</div>

<div id="workspace-panel-board" role="tabpanel" aria-labelledby="workspace-tab-board" hidden={workspaceId!=='board'}>

<main class="layout draft-workspace" bind:this={workspace}
  style:--workspace-left={span ? leftWidth + 'px' : undefined}
  style:--workspace-right={span ? rightWidth + 'px' : undefined}>
  <aside class="panel workspace-inspector" data-panel-id="inspector" id="workspace-pick-inspector" aria-label="Pick inspector" tabindex="-1" bind:this={inspectorPane}>
    <div class="panel-head">
      <h2 class="panel-title">Pick inspector</h2>
      <span id="selectedConfidence" class="muted">{store.selectedRow?.cf || '-'}</span>
    </div>
    <div class="panel-body">
      {#if inspectorReturn}
        <button type="button" class="btn small context-return" onclick={() => { if (inspectorReturn) returnTo(inspectorReturn); }}>Back to {inspectorReturn.label}</button>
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
          aria-controls="workspace-view" onclick={() => { if (view.id === 'history') historyCoach = ''; openBoardView(view.id); }}>
          {view.label}
        </button>
      {/each}
    </nav>
    <section class="panel-body workspace-view" id="workspace-view" aria-label={views.find((view) => view.id === active)?.label} bind:this={workbenchPane}>
      {#if active === 'plan'}
        <DraftPlanPanel onBattleSix={() => openBoardView('roster', 'six')} />
      {:else if active === 'roster'}
        <h3 class="roster-heading">{!live ? 'Planning roster' : store.draftState.transactions.length ? 'Current roster' : 'Drafted roster'}</h3>
        <div class="roster-tools" role="group" aria-label="Roster views">
          <button class="btn small" type="button" aria-pressed={rosterView==='list'} onclick={() => openBoardView('roster', 'list')}>Roster list</button>
          <button class="btn small" type="button" aria-pressed={rosterView==='six'} onclick={() => openBoardView('roster', 'six')}>Battle six</button>
        </div>
        {#if rosterView === 'six'}<RoleChecklistPanel section="battleSix" />
        {:else}
          <RosterPanel />
          <button class="btn small context-return" type="button" onclick={() => store.exportRosterAsCsv()}>Export roster CSV</button>
          {#if live && store.draftState.completedAt}<TransactionsPanel />{/if}
        {/if}
      {:else if active === 'live'}<AssistantPanel onHistory={() => { historyCoach = ''; openBoardView('history'); }} {reviewSeed} onConsumeReview={() => reviewSeed=null} onInspect={openInspector} />
      {:else}{#key store.activeLeagueId + ':' + historyVersion}<DraftHistoryPanel initialCoach={historyCoach} onInspect={openInspector} />{/key}
      {/if}
    </section>
  </aside>
</main>

<footer class="shortcut-bar">
  <span class="keycap">[ / ]</span> search ·
  <span class="keycap">[ f ]</span> filters ·
  <span class="keycap">[ 0-9 ]</span> views ·
  <span class="keycap">[ ESC ]</span> clear selection ·
  <span role="status">{store.draftSaveStatus === 'error' ? 'Draft not saved locally' : store.draftSaveStatus === 'saved' ? 'Draft saved locally' : 'Local draft storage'}</span> · catalog snapshot <span id="generatedSnapshot" title={store.generated ?? undefined}>{store.generated ? store.generated.slice(0, 10) : ''}</span>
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
      <TargetsPanel wide bind:queue={scoutRole} onInspect={openInspector} onNavigate={recordLocation} />
    {/if}
  </div>
  <div class="tool-panel compare-content" id="workspace-panel-compare" role="tabpanel"
    aria-labelledby="workspace-tab-compare" hidden={workspaceId!=='compare'}>
    {#if seen.includes('compare')}
      <CompareTray bind:viewId={compareView} onInspect={openInspector} onNavigate={recordLocation} />
    {/if}
  </div>
  <div class="tool-panel reference-content" id="workspace-panel-wiki" role="tabpanel"
    aria-labelledby="workspace-tab-wiki" hidden={workspaceId!=='wiki'}>
    {#if workspaceId === 'wiki' && wikiReturn}
      <div class="wiki-return">
        <button type="button" class="btn small" onclick={() => { if (wikiReturn) returnTo(wikiReturn); }}>Back to {wikiReturn.label}</button>
      </div>
    {/if}
    {#if seen.includes('wiki')}<WikiDialog bind:this={wiki} onInspect={openInspector} onNavigate={recordLocation} />{/if}
  </div>
  <div class="tool-panel prep-content" id="workspace-panel-prep" role="tabpanel"
    aria-labelledby="workspace-tab-prep" hidden={workspaceId!=='prep'}>
    {#if seen.includes('prep')}{#key store.activeLeagueId}<MatchPrep onOpenNotebook={betaEnabled ? openBetaFixture : undefined} />{/key}{/if}
  </div>
  {#if betaEnabled && notebook}
    <div class="tool-panel prep-content" id="workspace-panel-beta" role="tabpanel"
      aria-labelledby="workspace-tab-beta" hidden={workspaceId !== 'beta'}>
      {#await notebook}
        <p role="status">Loading Match Notebook…</p>
      {:then { default: MatchNotebook }}
        {#key store.activeLeagueId}
          {#key fixtureRequest?.version}
            <MatchNotebook onOpenSchedule={() => openWorkspace('prep')}
              initialFixtureId={fixtureRequest?.league === store.activeLeagueId ? fixtureRequest.id : undefined} />
          {/key}
        {/key}
      {:catch}
        <p role="alert">Match Notebook could not load. Reload the planner and try again.</p>
      {/await}
    </div>
  {:else if betaEnabled}
    <div id="workspace-panel-beta" role="tabpanel" aria-labelledby="workspace-tab-beta" hidden></div>
  {/if}
  {#if betaEnabled && typeQuiz}
    <div class="tool-panel prep-content" id="workspace-panel-typeQuiz" role="tabpanel"
      aria-labelledby="workspace-tab-typeQuiz" hidden={workspaceId !== 'typeQuiz'}>
      {#await typeQuiz}
        <p role="status">Loading Type Chart Test…</p>
      {:then { default: TypeChartQuiz }}
        <TypeChartQuiz />
      {:catch}
        <p role="alert">Type Chart Test could not load. Reload the planner and try again.</p>
      {/await}
    </div>
  {:else if betaEnabled}
    <div id="workspace-panel-typeQuiz" role="tabpanel" aria-labelledby="workspace-tab-typeQuiz" hidden></div>
  {/if}
</main>
</div>

<SetupDialog />
<SettingsDialog onResetLayout={resetLayout} {betaEnabled} onBetaChange={setBeta} />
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
  .planner-app {
    min-inline-size: 0;
    --workspace-gutter: clamp(var(--sp-2), 1.15vw, var(--sp-4));
  }
  .tool-zone { min-width: 0; }
  .tool-panel { min-width: 0; }
  .tool-panel[hidden] { display: none; }
  .prep-content { padding: var(--sp-3); }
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
  }
</style>
