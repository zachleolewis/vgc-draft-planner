<script lang="ts">
  import WatchControl from './WatchControl.svelte';
  import { roleLabel } from '../lib/roleLabel.ts';
  import { nationalDexNumber } from '../lib/nationalDex.ts';
  import { SvelteMap } from 'svelte/reactivity';
  import type { FilterState } from '../../shared/types.ts';
  import {
    ALL_TYPES,
    CONFIDENCE_TIERS,
    TYPE_GLYPHS,
    legal,
    mdPending,
    roleProfileOf,
    typesOf,
  } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';
  import { BOARD_SORT_OPTIONS, BOARD_STATS, parseBoardQuery } from '../lib/boardSearch.ts';
  import { championsMdWikiDex } from '../lib/championsMdWiki.ts';
  import { roleGroup } from '../lib/rolePreview.ts';
  import { effectiveBoardSort } from '../lib/facets.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import { isBoardRowTarget } from '../lib/boardRowGesture.ts';
  import BigBoard from './BigBoard.svelte';
  import BoardViews from './BoardViews.svelte';

  interface Props {
    facetsOpen?: boolean;
    onToggleFacets?: () => void;
    onSelectRow: (id: string, row: HTMLElement) => void;
  }

  let { facetsOpen = $bindable(false), onToggleFacets, onSelectRow }: Props = $props();

  let quickField = $state('move');
  let quickValue = $state('');
  let quickNumber = $state<number | undefined>();
  let quickOperator = $state('>=');

  let roleSearch = $state('');
  function groupRoles(roles: string[], query = '') {
    const groups = new SvelteMap<string, string[]>();
    const needle = query.trim().toLowerCase();
    for (const role of [...new Set(roles)].sort((a, b) => a.localeCompare(b))) {
      const group = roleGroup(role);
      if (needle && ![role, group].some((value) => value.toLowerCase().includes(needle))) continue;
      groups.set(group, [...(groups.get(group) ?? []), role]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }

  const f = $derived(store.draftState.filters);
  const catalogRoles = $derived([...new Set([...store.defaultRoles, ...store.allRoles])]);
  const singleRoleGroups = $derived(groupRoles(catalogRoles));
  const roleGroups = $derived(groupRoles(catalogRoles.filter((name) => !f.roles.includes(name)), roleSearch));
  const searchClauses = $derived(parseBoardQuery(f.query || ''));
  const activeSort = $derived(effectiveBoardSort(f));
  const filterCount = $derived(store.filterChips.length - searchClauses.filter(c => c.kind === 'sort').length);
  const sortFromSearch = $derived(searchClauses.some(c => c.kind === 'sort'));
  const searchHint = $derived(searchClauses.find(c => c.kind === 'incomplete')?.hint);
  const quickIsStat = $derived(BOARD_STATS.some(([key]) => key === quickField));
  const quickSuggestions = $derived.by(() => {
    if (!facetsOpen || quickIsStat) return [];
    const mdDex = championsMdWikiDex(store.wikiDex);
    const source = quickField === 'move' ? mdDex?.moves : mdDex?.abilities;
    const query = quickValue.trim().toLowerCase();
    const names = [...new Set(Object.values(source || {}).map(entry => entry.n))].sort();
    return (query ? names.filter(name => name.toLowerCase().includes(query)) : names).slice(0, 35);
  });
  const isPreDraft = $derived(store.draftState.mode === 'pre-draft');
  const takenSet = $derived(isPreDraft ? store.planIds : store.pickedIds);

  const explicitUnknown = $derived(
    Array.isArray(f.confidences) && f.confidences.includes('Unknown')
  );
  // A typed query is an explicit lookup, so Unknown-tier matches join the board instead of hiding on the shelf.
  const searching = $derived(searchClauses.some(c => c.kind !== 'sort' && c.kind !== 'incomplete'));
  const unknownRows = $derived(store.sortedFilteredRows.filter(r => r.cf === 'Unknown' && !mdPending(r) && store.scoreFor(r.id, 'absolute') == null));
  const rankedRows = $derived(
    explicitUnknown || searching
      ? store.sortedFilteredRows
      : store.sortedFilteredRows.filter(r => r.cf !== 'Unknown' || mdPending(r) || store.scoreFor(r.id, 'absolute') != null)
  );
  const allRows = $derived(
    f.hideMdPending ? rankedRows.filter(r => !mdPending(r)) : rankedRows
  );
  const pendingCount = $derived(allRows.filter(mdPending).length);

  const allLegalUnknown = $derived.by(() => {
    if (f.hideUnknown) return [];
    if (searching && !explicitUnknown) return [];
    return unknownRows;
  });

  const pageSize = $derived(store.uiPrefs.pageSize === 0 ? allRows.length || 1 : store.uiPrefs.pageSize);
  const totalPages = $derived(Math.max(1, Math.ceil(allRows.length / pageSize)));
  const currentPage = $derived(Math.max(1, Math.min(store.uiPrefs.page, totalPages)));
  const pageStart = $derived((currentPage - 1) * pageSize);
  const pagedRows = $derived(
    store.uiPrefs.pageSize === 0 ? allRows : allRows.slice(pageStart, pageStart + pageSize)
  );

  const cols = $derived(store.uiPrefs.cols);
  const boardCols = $derived(
    [
      '44px',
      'minmax(118px, 1fr)',
      cols.cost && '58px',
      cols.score && '58px',
      cols.conf && '50px',
      cols.types && 'minmax(96px, .9fr)',
      cols.roles && 'minmax(96px, 1.2fr)',
      cols.watch && '64px',
    ]
      .filter(Boolean)
      .join(' ')
  );

  const COL_LABELS = [
    ['cost', 'Pts'],
    ['score', 'Score'],
    ['conf', 'Conf.'],
    ['types', 'Types'],
    ['roles', 'Roles'],
    ['watch', 'Watch'],
  ] as const;

  function fmt(v: number | null | undefined): string {
    return v == null || !Number.isFinite(v) ? '—' : v.toFixed(1);
  }

  function handleToggleFacets() {
    if (onToggleFacets) onToggleFacets();
    else facetsOpen = !facetsOpen;
  }

  function chooseSort(sort: string) {
    if (!sortFromSearch) store.setFilter('sort', sort);
    else store.updateFilters({
      sort,
      query: searchClauses.filter(c => c.kind !== 'sort').map(c => c.raw).join(', '),
    });
  }

  function addQuickFilter(event: SubmitEvent) {
    event.preventDefault();
    const value = quickValue.trim();
    if (quickIsStat ? quickNumber == null || !Number.isInteger(quickNumber) || quickNumber < 0 : !value) return;
    const clause = quickIsStat
      ? `${quickField}:${quickOperator}${quickNumber}`
      : `${quickField}:${JSON.stringify(value)}`;
    store.setFilter('query', [...searchClauses.map(c => c.raw), clause].join(', '));
    quickValue = '';
    quickNumber = undefined;
  }
</script>

<div class="toolbar search-toolbar">
  <div class="field search-field">
    <label for="search">Search Pokémon</label>
    <input
      id="search"
      class="input"
      aria-describedby="powerSearchHelp"
      placeholder="move:Trick Room, speed:<120"
      value={f.query}
      oninput={(e) => store.setFilter('query', e.currentTarget.value)}
    />
  </div>
  <div class="field sort-field">
    <label for="sort">Sort</label>
    <select
      id="sort"
      value={activeSort}
      onchange={(e) => chooseSort(e.currentTarget.value)}
    >
      {#each BOARD_SORT_OPTIONS as [key, label] (key)}
        <option value={key}>{label}</option>
      {/each}
    </select>
    {#if sortFromSearch}<span class="muted">From search</span>{/if}
  </div>
  <button
    type="button"
    class="btn filter-toggle"
    class:primary={facetsOpen}
    id="toggleFacetsBtn"
    aria-expanded={facetsOpen}
    aria-controls="facetDrawer"
    title="Open filters (F)"
    onclick={handleToggleFacets}
  >
    Filters{filterCount ? ` (${filterCount})` : ''}
  </button>
  <BoardViews />
</div>

{#if searchHint}<p class="muted search-hint" role="status">{searchHint}</p>{/if}

<section id="facetDrawer" aria-label="Draft board filters" class="facet-drawer" class:hidden={!facetsOpen}>
  <div class="power-search">
    <div class="facet-label">Build a search</div>
    <p id="powerSearchHelp">All clauses must match: <code>ability:Intimidate, move:Fake Out, speed:&lt;120</code>.
      Sort with <code>sort:speed desc</code>. Uses base stats. Start a field with <code>-</code> to exclude it.</p>
    <form class="quick-filter-builder" onsubmit={addQuickFilter}>
      <label>
        Field
        <select aria-label="Quick filter field" bind:value={quickField} onchange={() => { quickValue = ''; quickNumber = undefined; }}>
          <option value="move">Move</option>
          <option value="ability">Ability</option>
          {#each BOARD_STATS as [key, label] (key)}
            <option value={key}>{label}</option>
          {/each}
        </select>
      </label>
      {#if quickIsStat}
        <label>
          Compare
          <select aria-label="Quick filter operator" bind:value={quickOperator}>
            <option value=">=">at least</option>
            <option value=">">greater than</option>
            <option value="<=">at most</option>
            <option value="<">less than</option>
            <option value="=">equal to</option>
          </select>
        </label>
        <label>Base stat <input type="number" min="0" step="1" bind:value={quickNumber} required /></label>
      {:else}
        <label>
          {quickField === 'move' ? 'Move name' : 'Ability name'}
          <input class="input" bind:value={quickValue} list="quickBoardSearchValues" required />
        </label>
        <datalist id="quickBoardSearchValues">
          {#each quickSuggestions as suggestion (suggestion)}
            <option value={suggestion}></option>
          {/each}
        </datalist>
      {/if}
      <button type="submit" class="btn small">Add filter</button>
    </form>
  </div>
  <div class="facet-group facet-row">
    <div class="field">
      <label for="maxCost">Max points</label>
      <select
        id="maxCost"
        value={f.maxCost}
        onchange={(e) => store.setFilter('maxCost', e.currentTarget.value)}
      >
        <option value="999">Any</option>
        <option value="20">20 or less</option>
        <option value="15">15 or less</option>
        <option value="10">10 or less</option>
        <option value="5">5 or less</option>
      </select>
    </div>
    <div class="field">
      <label for="roleFilter">Role</label>
      <select
        id="roleFilter"
        value={f.role}
        onchange={(e) => store.setFilter('role', e.currentTarget.value)}
      >
        <option value="All">All roles</option>
        {#if f.role && f.role !== 'All' && !catalogRoles.includes(f.role)}
          <option value={f.role}>{roleLabel(f.role)} (saved filter)</option>
        {/if}
        {#each singleRoleGroups as [group, names] (group)}
          <optgroup label={group}>
            {#each names as r (r)}<option value={r}>{roleLabel(r)}</option>{/each}
          </optgroup>
        {/each}
      </select>
    </div>
  </div>
  <div class="facet-group facet-checks">
    <label>
      <input type="checkbox" id="hideUnknownFilter" checked={f.hideUnknown}
        onchange={(e) => store.setFilter('hideUnknown', e.currentTarget.checked)} />
      Hide Unknown
    </label>
    <label>
      <input
        id="showUnavailable"
        type="checkbox"
        checked={f.showUnavailable}
        onchange={(e) => store.setFilter('showUnavailable', e.currentTarget.checked)}
      />
      Show unavailable
    </label>
    <label>
      <input
        id="hideMdPending"
        type="checkbox"
        checked={f.hideMdPending}
        onchange={(e) => store.setFilter('hideMdPending', e.currentTarget.checked)}
      />
      Hide M-D pending
    </label>
  </div>
  <div class="facet-group">
    <span class="facet-label">Confidence</span>
    <div id="facetConfidence" class="facet-pills">
      {#each CONFIDENCE_TIERS as tier (tier)}
        {@const on = f.confidences.includes(tier)}
        <button
          type="button"
          class="facet-pill"
          class:on
          aria-pressed={on}
          data-facet-conf={tier}
          title={tier === 'Unknown'
            ? 'Include unranked forms'
            : `Only show ${tier}-confidence forms`}
          onclick={() => store.toggleConfidenceFilter(tier)}
        >
          {tier} <span class="muted">({store.confidenceCounts[tier] ?? 0})</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="facet-group">
    <span class="facet-label">Types</span>
    <div id="facetTypes" class="facet-pills">
      {#each ALL_TYPES as t (t)}
        {@const on = f.types.includes(t)}
        <button
          type="button"
          class="facet-pill ty-{t.toLowerCase()}"
          class:on
          aria-pressed={on}
          data-facet-type={t}
          onclick={() => store.toggleTypeFilter(t)}
        >
          {TYPE_GLYPHS[t] || ''} {t}
        </button>
      {/each}
    </div>
  </div>

  <div class="facet-group">
    <span class="facet-label">
      Roles
      <button
        type="button"
        class="btn small"
        id="roleModeBtn"
        title="Toggle OR / AND role matching"
        onclick={() => store.toggleRoleMode()}
      >
        {f.roleMode || 'OR'}
      </button>
    </span>
    <input class="input role-filter-search" type="search" aria-label="Find a role to filter"
      placeholder="Find a role or group" bind:value={roleSearch} />
    <div id="facetRoles">
      {#if f.roles.length}
        <div class="role-filter-group">
          <span class="muted">Selected roles</span>
          <div class="facet-pills">
            {#each f.roles as r (r)}
              <button type="button" class="facet-pill on" aria-pressed="true" data-facet-role={r}
                title="Remove {roleLabel(r)}" onclick={() => store.toggleRoleFilter(r)}>
                {roleLabel(r)}{!catalogRoles.includes(r) ? ' (saved filter)' : ''}
              </button>
            {/each}
          </div>
        </div>
      {/if}
      <div class="role-filter-catalog">
        {#each roleGroups as [group, names] (group)}
          <div class="role-filter-group">
            <span class="muted">{group}</span>
            <div class="facet-pills">
              {#each names as r (r)}
                <button type="button" class="facet-pill" aria-pressed="false" data-facet-role={r}
                  onclick={() => store.toggleRoleFilter(r)}>{roleLabel(r)}</button>
              {/each}
            </div>
          </div>
        {:else}
          <p class="muted">{roleSearch.trim() ? 'No available roles match.' : 'No more roles to add.'}</p>
        {/each}
      </div>
    </div>
  </div>

  <div class="facet-group facet-row">
    <div class="field">
      <label for="minCost">Min pts</label>
      <input
        id="minCost"
        class="input min-cost-input"
        type="number"
        min="0"
        max="40"
        value={f.minCost}
        oninput={(e) =>
          store.setFilter(
            'minCost',
            Math.max(0, Math.min(40, Number(e.currentTarget.value) || 0))
          )}
      />
    </div>
    <div class="field">
      <label for="minCostRange">Cost band</label>
      <div class="dual-range">
        <input
          id="minCostRange"
          type="range"
          min="0"
          max="40"
          value={f.minCost}
          aria-label="Minimum cost slider"
          oninput={(e) => store.setFilter('minCost', Number(e.currentTarget.value))}
        />
        <input
          id="maxCostRange"
          type="range"
          min="0"
          max="40"
          value={f.maxCost === '999' ? 40 : Number(f.maxCost)}
          aria-label="Maximum cost slider"
          oninput={(e) => {
            const v = Number(e.currentTarget.value);
            store.setFilter('maxCost', v >= 40 ? '999' : String(v));
          }}
        />
      </div>
    </div>
    <div class="field">
      <label for="facetAvailability">Availability</label>
      <select
        id="facetAvailability"
        value={f.availability}
        onchange={(e) =>
          store.setFilter(
            'availability',
            e.currentTarget.value as FilterState['availability']
          )}
      >
        <option value="all">All</option>
        <option value="free">Free</option>
        <option value="planned">Planned</option>
        <option value="taken">Taken</option>
        <option value="battleSix">Battle six</option>
      </select>
    </div>
    <div class="field">
      <label for="minSample">Sample floor</label>
      <select
        id="minSample"
        value={String(f.minSample)}
        onchange={(e) => store.setFilter('minSample', Number(e.currentTarget.value))}
      >
        <option value="0">Any n</option>
        <option value="1000">n ≥ 1,000</option>
        <option value="10000">n ≥ 10,000</option>
        <option value="100000">n ≥ 100,000</option>
      </select>
    </div>
  </div>

</section>

<div id="activeChips" class="active-chips">
  {#if store.filterChips.length}
    {#each store.filterChips as chip (chip.key)}
      <button
        type="button"
        class="chip-btn"
        data-clear-chip={chip.key}
        aria-label={`Remove ${chip.label}`}
        onclick={() => store.clearChip(chip.key)}
      >
        {chip.label} ×
      </button>
    {/each}
    <button
      type="button"
      class="chip-btn clear-all"
      id="clearAllFilters"
      onclick={() => store.resetFilters()}
    >
      Clear all
    </button>
  {:else}
    <span class="muted">No active filters</span>
  {/if}
</div>

<div class="board-meta">
  <span id="filterSummary">
    {store.legalRowsCount} league-legal forms · {takenSet.size} {isPreDraft ? 'planned' : 'taken'}{activeSort === 'value' ? ' · verified value: B- or better, n ≥ 1,000' : ''}
  </span>
  <div class="meta-controls">
    <details class="col-chooser" id="colChooser">
      <summary class="btn small">Columns</summary>
      <div class="col-chooser-menu" id="colChooserMenu">
        {#each COL_LABELS as [key, lbl] (key)}
          <label>
            <input
              type="checkbox"
              data-col-toggle={key}
              checked={cols[key] !== false}
              onchange={(e) => {
                store.uiPrefs.cols[key] = e.currentTarget.checked;
              }}
            />
            {lbl}
          </label>
        {/each}
      </div>
    </details>
  </div>
</div>

<div id="boardPager" class="board-pager">
  <span aria-live="polite">
    Showing {allRows.length ? pageStart + 1 : 0}–{pageStart + pagedRows.length} of {allRows.length} (Page {currentPage}/{totalPages})
  </span>
  {#if pendingCount}
    <span class="muted" id="mdPendingNote">
      {pendingCount} M-D addition{pendingCount === 1 ? '' : 's'} pending CTCL pricing
    </span>
  {/if}
  <div class="pager-controls">
    <button
      type="button"
      class="btn small"
      data-page={currentPage - 1}
      disabled={currentPage <= 1}
      onclick={() => {
        store.uiPrefs.page = Math.max(1, currentPage - 1);
      }}
    >
      Prev
    </button>
    <button
      type="button"
      class="btn small"
      data-page={currentPage + 1}
      disabled={currentPage >= totalPages}
      onclick={() => {
        store.uiPrefs.page = Math.min(totalPages, currentPage + 1);
      }}
    >
      Next
    </button>
    <select
      id="pageSizeSelect"
      class="page-size-select"
      aria-label="Rows per page"
      value={String(store.uiPrefs.pageSize)}
      onchange={(e) => {
        store.uiPrefs.pageSize = Number(e.currentTarget.value);
        store.uiPrefs.page = 1;
      }}
    >
      <option value="50">50</option>
      <option value="100">100</option>
      <option value="0">All</option>
    </select>
  </div>
</div>

<div
  id="board"
  class="board"
  class:board-cards={store.uiPrefs.viewMode === 'cards'}
  class:hidden={store.uiPrefs.bigBoard}
  role="table"
  aria-label="Draft board"
  style:--board-cols={boardCols}
>
  <div class="board-head" role="row">
    <span class="pokemon-column-heading" role="columnheader" aria-colspan="2">Pokémon</span>
    {#if cols.cost}<span class="num-col-head" role="columnheader">Pts</span>{/if}
    {#if cols.score}<span class="num-col-head" role="columnheader">Score</span>{/if}
    {#if cols.conf}<span role="columnheader">Conf.</span>{/if}
    {#if cols.types}<span role="columnheader">Types</span>{/if}
    {#if cols.roles}<span role="columnheader">Roles</span>{/if}
    {#if cols.watch}<span role="columnheader">Watch</span>{/if}
  </div>

  {#each pagedRows as r (r.id)}
    {@const dex = nationalDexNumber(r.s)}
    {@const isTaken = takenSet.has(r.id)}
    {@const isLegal = legal(r)}
    {@const isPending = mdPending(r)}
    {@const sc = store.scoreFor(r.id)}
    {@const profile = roleProfileOf(r)}
    {@const primChips = profile.filter(x => x.tier === 'primary').slice(0, 3)}
    {@const flexRoles = profile.filter(x => x.tier === 'secondary')}
    {@const flexCount = flexRoles.length}
    {@const sampleTitle = `Confidence ${r.cf || 'Unknown'} · Sample: ${r.sb || 'none'}${r.ws ? ` · Win n=${Number(r.ws).toLocaleString()}` : ''}`}
    <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
    <article
      class="mon"
      class:selected={store.draftState.selectedId === r.id}
      class:taken={isTaken}
      class:illegal={!isLegal}
      class:pending={isPending}
      data-select={r.id}
      tabindex="0"
      role="row"
      aria-label="{r.n}, {r.c != null ? `${r.c} points` : 'no cost'}, {isTaken ? 'taken' : r.leagueStatus === 'unpriced' ? 'unpriced' : isLegal ? 'available' : isPending ? 'M-D addition, price pending' : 'unavailable'}"
      onclick={(e) => { if (isBoardRowTarget(e)) onSelectRow(r.id, e.currentTarget); }}
      onkeydown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelectRow(r.id, e.currentTarget);
        }
      }}
    >
      <SpriteIcon row={r} />
      <div class="mon-identity" role="cell">
        <div class="mon-name">{r.n}</div>
        <div class="mon-code">
          {#if dex}<span class="national-dex" title="National Pokédex number">#{dex}</span>{#if r.n !== r.s} · {/if}{/if}{#if r.n !== r.s}{r.s}{/if}
          {#if isTaken}
            <span class="tag bad">Taken</span>
          {:else if !isLegal && !isPending}
            <span class="tag warn">Unavailable</span>
          {/if}
        </div>
      </div>
      {#if cols.cost}
        <div
          class="cost"
          class:pending={isPending}
          role="cell"
          title={isPending ? 'M-D addition — CTCL has not set a point value yet' : undefined}
        >
          {r.c != null ? `${r.c} pts` : isPending ? 'TBD' : '—'}
        </div>
      {/if}
      {#if cols.score}
        <div class="score" role="cell">{fmt(sc)}</div>
      {/if}
      {#if cols.conf}
        <div role="cell">
          <span class="tag" title={sampleTitle}>{r.cf || 'Unknown'}</span>
        </div>
      {/if}
      {#if cols.types}
        <div class="mon-sub" role="cell">
          {#if typesOf(r).length}
            {#each typesOf(r) as t (t)}
              <TypeChip typeName={t} />
            {/each}
          {:else}
            <span class="muted">—</span>
          {/if}
        </div>
      {/if}
      {#if cols.roles}
        <div class="mon-roles" role="cell">
          {#if profile.length}
            <div class="board-role-list">
              {#each primChips as x (x.role)}
                <span class="role-chip" title="{roleLabel(x.role)} ({x.pct}%)">{roleLabel(x.role)}</span>
              {/each}
              {#if flexCount}
                <span class="role-chip flex" title={flexRoles.map(x => `${roleLabel(x.role)} (${x.pct}%)`).join(', ')}>+{flexCount} flex</span>
              {/if}
            </div>
          {:else}
            {r.sg || 'No role data'}
          {/if}
        </div>
      {/if}
      {#if cols.watch}
        <div class="mon-watch" role="cell">
          <WatchControl id={r.id} name={r.n} board />
        </div>
      {/if}
    </article>
  {:else}
    <div class="empty">No Pokémon match.</div>
  {/each}
</div>

<BigBoard rows={store.sortedFilteredRows} />

{#if explicitUnknown || !searching}
<details id="unknownShelf" class="unknown-shelf">
  <summary>
    No rating in this source (<span id="unknownShelfCount">{allLegalUnknown.length}</span>)
  </summary>
  <div id="unknownShelfList" class="unknown-shelf-list">
    {#if allLegalUnknown.length}
      {#each allLegalUnknown as r (r.id)}
        <button
          type="button"
          class="chip-btn"
          data-select={r.id}
          title="Unranked: no usage, win rate, or moveset data."
          onclick={e => onSelectRow(r.id, e.currentTarget)}
        >
          {r.n}{r.c != null ? ` (${r.c}p)` : ''}
        </button>
      {/each}
    {:else}
      <span class="muted">No unranked forms.</span>
    {/if}
  </div>
</details>
{/if}

<style>
  .pokemon-column-heading { grid-column: span 2; }
  .search-toolbar {
    display: flex;
    align-items: end;
    flex-wrap: wrap;
  }
  .search-toolbar .search-field { flex: 1 1 13rem; min-width: 0; }
  .search-toolbar .sort-field { flex: 0 1 11rem; min-width: 0; }
  .search-toolbar :is(input, select) { min-width: 0; width: 100%; }
  .filter-toggle { flex-shrink: 0; min-height: 33px; }
  .facet-drawer, .facet-drawer :is(input, select) { min-width: 0; max-width: 100%; }
  .search-hint { margin: 0; padding: 6px 12px; }
  .power-search {
    padding-block: 4px 8px;
    border-bottom: 1px solid var(--line);
    min-width: 0;
  }
  .board-meta { flex-wrap: wrap; }
  .quick-filter-builder select,
  .quick-filter-builder input { max-width: 100%; }
  .power-search p {
    margin: 5px 0 8px;
    overflow-wrap: anywhere;
  }
  .quick-filter-builder {
    display: flex;
    align-items: end;
    flex-wrap: wrap;
    gap: 8px;
  }
  .quick-filter-builder label {
    display: grid;
    gap: 4px;
    max-width: 100%;
  }
  .quick-filter-builder input[type='number'] {
    width: 9ch;
  }
  .board-cards:not(.hidden) {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 235px), 1fr));
    min-width: 0;
  }
  .board-cards .mon {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    min-width: 0;
  }
  .board-cards .mon-identity {
    min-width: 0;
    grid-column: span 2;
  }
  .board-cards .mon-roles,
  .board-cards .mon-sub,
  .board-cards .mon-watch {
    grid-column: 1 / -1;
    min-width: 0;
  }
  .board-cards .mon-roles {
    display: block;
    overflow: visible;
    overflow-wrap: anywhere;
  }
  .board-cards .empty {
    grid-column: 1 / -1;
  }
  .meta-controls {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .min-cost-input {
    width: 76px;
  }
  .pager-controls {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .page-size-select {
    width: auto;
  }
  .role-filter-search { width: min(100%, 260px); margin: 4px 0; }
  .role-filter-group { display: grid; gap: 4px; margin: 6px 0; }
  .role-filter-catalog { max-height: 12rem; overflow: auto; padding: 0 4px 4px 0; }
  .facet-pill.on {
    outline: 2px solid var(--sel);
  }
</style>
