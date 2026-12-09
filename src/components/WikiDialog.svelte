<script module lang="ts">
  type Category = WikiKind | 'pokemon';
  type WikiLocation = { category: Category; query: string; id: string | null; type: string; filter: string; exact: boolean; learnsetOpen: boolean; returnMove?: string };
  export type WikiNavigationLocation = {
    article: WikiLocation;
    history: WikiLocation[];
    indexScroll: number;
    detailScroll: number;
  };
</script>

<script lang="ts">
  import { publicProfile } from "../lib/profile.ts";
  import { tick } from 'svelte';
  import { MOVE_CATEGORY_GLYPHS, legal, typesOf } from '../../shared/scoring.ts';
  import { championsMdWikiAbilities, championsMdWikiDex, championsMdWikiMoves } from '../lib/championsMdWiki.ts';
  import { wikiMatchesType, wikiPoolLinks } from '../lib/wikiBrowse.ts';
  import PokemonSpeedSummary from './PokemonSpeedSummary.svelte';
  import PokemonUsageStats from './PokemonUsageStats.svelte';
  import RankedSetEvidence from './RankedSetEvidence.svelte';
  import LearnsetRows from './LearnsetRows.svelte';
  import { fmtMoveAcc, championsLearnsetRows } from '../lib/learnsetRows.ts';
  import ItemChip from './ItemChip.svelte';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import TypingCoverage from './TypingCoverage.svelte';
  import { store } from '../lib/state.svelte.ts';
  import {
    matchingPoolForWiki, normWiki,
    baseStatColor, pokemonBaseStats, STAT_LABELS, wikiCandidates, wikiSearchSuggestions, type WikiKind, type WikiSuggestion,
  } from '../lib/wiki.ts';

  let { onInspect, onNavigate }: {
    onInspect: (id: string) => void;
    onNavigate: (origin?: WikiNavigationLocation) => void;
  } = $props();
  let detailPane: HTMLElement | undefined = $state();
  let indexPane: HTMLElement | undefined = $state();
  let searchInput: HTMLInputElement | undefined = $state();

  async function retryWiki(event: MouseEvent) {
    if (store.wikiLoading) return;
    const button = event.currentTarget;
    // On success the button is removed. Do not grab focus if the user moved elsewhere.
    const restoreFocus = document.activeElement === button;
    const loaded = await store.loadWikiDex();
    await tick();
    if (loaded && restoreFocus && searchInput?.getClientRects().length
      && (document.activeElement === document.body || document.activeElement === button)) {
      searchInput.focus({ preventScroll: true });
    }
  }

  const categories: { id: Category; name: string }[] = [
    { id: 'pokemon', name: 'Pokémon' }, { id: 'move', name: 'Moves' },
    { id: 'ability', name: 'Abilities' }, { id: 'item', name: 'Items' },
  ];
  let history = $state.raw<WikiLocation[]>([]);
  let articleRevision = 0;
  let pokemonMode = $state(false);
  let exactLink = $state(false);
  let learnsetOpen = $state(false);
  let browseFilter = $state('');
  let browseType = $state('');
  let selectedId = $state<string | null>(null);
  let pokemonQuery = $state('');
  const category = $derived(pokemonMode ? 'pokemon' : store.wikiPrefs.kind);
  const categoryName = $derived(categories.find(option => option.id === category)?.name ?? '');
  const query = $derived(pokemonMode ? pokemonQuery : store.wikiPrefs.search);
  const wikiDex = $derived(championsMdWikiDex(store.wikiDex));
  let typeaheadOpen = $state(false);
  let activeSuggestion = $state(-1);
  let searchOrigin: WikiNavigationLocation | undefined;
  const resultKinds: Record<Category, string> = { pokemon: 'Pokémon', move: 'Move', ability: 'Ability', item: 'Item' };
  const suggestions = $derived(typeaheadOpen ? wikiSearchSuggestions(wikiDex, store.data, query) : []);
  const showSuggestions = $derived(typeaheadOpen && Boolean(query.trim()));
  const activeResult = $derived(showSuggestions ? suggestions[activeSuggestion] : undefined);
  const legalPool = $derived(store.data.filter(legal));
  const poolTypes = $derived([...new Set(store.data.flatMap(typesOf))].sort());
  const moveTypes = $derived([...new Set(Object.values(wikiDex?.moves ?? {}).map(move => move.t).filter(Boolean))].sort());
  const abilityLinks = $derived(wikiPoolLinks(legalPool, wikiDex, 'ability', store.requiredItemFor, championsMdWikiAbilities));
  const itemLinks = $derived(wikiPoolLinks(legalPool, wikiDex, 'item', store.requiredItemFor));
  const filtersActive = $derived(Boolean(browseType || browseFilter));
  const candidates = $derived(wikiCandidates(wikiDex, category, query, store.data, id => {
    if (category === 'pokemon') {
      const row = store.dataById.get(id);
      if (!row || !wikiMatchesType([row], browseType)) return false;
      if (browseFilter === 'draftable') return legal(row);
      if (browseFilter === 'available') return legal(row) && !store.draftConflict(row);
      return true;
    }
    if (exactLink) {
      const bucket = category === 'move' ? wikiDex?.moves : category === 'ability' ? wikiDex?.abilities : wikiDex?.items;
      if (normWiki(id) !== normWiki(query) && normWiki(bucket?.[id]?.n) !== normWiki(query)) return false;
    }
    if (category === 'move') {
      const move = wikiDex?.moves[id];
      return (!browseFilter || move?.c === browseFilter) && (!browseType || move?.t === browseType);
    }
    if (category === 'ability') {
      const holders = abilityLinks.get(normWiki(id)) ?? [];
      return (!browseFilter || holders.length > 0) && wikiMatchesType(holders, browseType);
    }
    const holders = itemLinks.get(normWiki(id)) ?? [];
    if (browseFilter === 'held') return holders.length > 0;
    if (browseFilter === 'required') return holders.some(row => isRequiredItem(row, id));
    return true;
  }));
  const entry = $derived(candidates.find(candidate => candidate.id === selectedId) ?? candidates[0]);
  const resolved = $derived.by(() => {
    const dex = wikiDex;
    if (!entry || !dex || category === 'pokemon') return null;
    if (category === 'move') return { kind: category, id: entry.id, entry: dex.moves[entry.id] } as const;
    if (category === 'ability') return { kind: category, id: entry.id, entry: dex.abilities[entry.id] } as const;
    return { kind: category, id: entry.id, entry: dex.items[entry.id] } as const;
  });
  const mon = $derived(category === 'pokemon' && entry ? store.dataById.get(entry.id) : undefined);
  let detailAttempted = $state<string | null>(null);
  $effect(() => {
    const id = mon?.id;
    if (!id || mon?._evLoaded || window.offlineBundle) return;
    let current = true;
    void store.ensurePokemonDetail(id).then(() => {
      if (current) detailAttempted = id;
    });
    return () => { current = false; };
  });
  const loadingDetail = $derived(Boolean(mon && !mon._evLoaded && !window.offlineBundle && detailAttempted !== mon.id));
  const showRanked = $derived(publicProfile || store.evidenceLens !== 'tournament');
  const allowMove = (name: string) => Boolean(wikiDex?.moves[normWiki(name)]);
  const stats = $derived(mon ? pokemonBaseStats(store.wikiDex, mon.id, mon) : null);
  const statScale = $derived(Math.max(180, ...(stats?.slice(0, 6) ?? [])));
  const abilities = $derived(mon ? championsMdWikiAbilities(mon).filter(name => wikiDex?.abilities[normWiki(name)]) : []);
  const learnset = $derived(mon ? championsLearnsetRows(mon, wikiDex) : []);

  function isRequiredItem(row: Parameters<typeof store.requiredItemFor>[0], id: string) {
    const item = normWiki(store.requiredItemFor(row));
    return Boolean(item && (item === normWiki(id) || item === normWiki(wikiDex?.items[id]?.n)));
  }

  function setCategory(next: Category) {
    closeTypeahead();
    learnsetOpen = false;
    pokemonMode = next === 'pokemon';
    if (next !== 'pokemon') store.wikiPrefs.kind = next;
    resetFilters();
    setSearch('');
  }

  function setSearch(query: string, exact = false) {
    exactLink = exact;
    selectedId = null;
    if (pokemonMode) pokemonQuery = query;
    else {
      store.wikiPrefs.key = query;
      store.wikiPrefs.search = query;
    }
    rewindPanes();
  }

  function rewindPanes() {
    articleRevision++;
    indexPane?.scrollTo(0, 0);
    detailPane?.scrollTo(0, 0);
  }

  function filterChanged() {
    selectedId = null;
    rewindPanes();
  }

  function resetFilters() {
    browseType = '';
    browseFilter = '';
    filterChanged();
  }

  function currentLocation(returnMove?: string): WikiLocation {
    return { category, query, id: entry?.id ?? null, type: browseType, filter: browseFilter, exact: exactLink, learnsetOpen, returnMove };
  }

  export function getNavigationLocation(): WikiNavigationLocation {
    return { article: currentLocation(), history, indexScroll: indexPane?.scrollTop ?? 0,
      detailScroll: detailPane?.scrollTop ?? 0 };
  }

  function applyLocation(location: WikiLocation) {
    setCategory(location.category);
    setSearch(location.query, location.exact);
    browseType = location.type;
    browseFilter = location.filter;
    selectedId = location.id;
    learnsetOpen = location.learnsetOpen;
  }

  export async function restoreNavigationLocation(location: WikiNavigationLocation) {
    applyLocation(location.article);
    history = location.history;
    const revision = articleRevision;
    await tick();
    if (revision !== articleRevision || detailPane?.closest('[hidden]')) return;
    indexPane?.scrollTo(0, location.indexScroll);
    detailPane?.scrollTo(0, location.detailScroll);
  }

  export function openReference(kind: WikiKind, key: string, recordNavigation: boolean) {
    if (key) openEntry(kind, key, undefined, recordNavigation);
    else searchInput?.focus({ preventScroll: true });
  }

  function browseCategory(next: Category) {
    if (next === category) return;
    onNavigate();
    setCategory(next);
  }

  function closeTypeahead() {
    typeaheadOpen = false;
    activeSuggestion = -1;
    searchOrigin = undefined;
  }

  function onSearchInput(value: string) {
    searchOrigin ??= getNavigationLocation();
    setSearch(value);
    activeSuggestion = -1;
    typeaheadOpen = Boolean(value.trim());
  }

  function openSuggestion(result: WikiSuggestion) {
    const origin = searchOrigin ?? getNavigationLocation();
    closeTypeahead();
    if (origin.article.category === result.kind && origin.article.query === result.name
        && origin.article.id === result.id && origin.article.exact && !origin.article.type && !origin.article.filter) {
      applyLocation(origin.article);
      void revealArticle(true, false);
      return;
    }
    onNavigate(origin);
    history = [...history.slice(-19), origin.article];
    if (result.kind !== category) setCategory(result.kind);
    resetFilters();
    setSearch(result.name, true);
    selectedId = result.id;
    void revealArticle(true);
  }

  function searchKeys(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape' && showSuggestions) {
      event.preventDefault();
      event.stopPropagation();
      closeTypeahead();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && query.trim()) {
      event.preventDefault();
      typeaheadOpen = true;
      if (!suggestions.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      activeSuggestion = activeSuggestion < 0 ? (delta > 0 ? 0 : suggestions.length - 1)
        : (activeSuggestion + delta + suggestions.length) % suggestions.length;
      void tick().then(() => document.getElementById('wiki-suggestion-' + activeSuggestion)?.scrollIntoView({ block: 'nearest' }));
    } else if (event.key === 'Enter' && showSuggestions) {
      event.preventDefault();
      const result = activeResult ?? suggestions[0];
      if (result) openSuggestion(result);
    } else if (event.key === 'Enter' && entry) {
      event.preventDefault();
      void revealArticle(true);
    }
  }

  function openEntry(next: Category, name: string, returnMove?: string, recordNavigation = true) {
    closeTypeahead();
    if (next === category && query === name && entry?.name === name && !filtersActive) {
      void revealArticle(true, false);
      return;
    }
    if (recordNavigation) onNavigate();
    history = [...history.slice(-19), currentLocation(returnMove)];
    if (next !== category) setCategory(next);
    resetFilters();
    setSearch(name, true);
    void revealArticle(true);
  }

  function goBack() {
    const previous = history.at(-1);
    if (!previous) return;
    onNavigate();
    history = history.slice(0, -1);
    applyLocation(previous);
    if (previous.returnMove) void restoreMoveFocus(previous.returnMove);
    else void revealArticle(true);
  }

  async function restoreMoveFocus(id: string) {
    const revision = ++articleRevision;
    await tick();
    if (revision !== articleRevision || detailPane?.closest('[hidden]')) return;
    const target = detailPane?.querySelector<HTMLButtonElement>("[data-wiki-move=" + CSS.escape(id) + "]");
    if (!target) { void revealArticle(true); return; }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
  }

  function browseKeys(event: KeyboardEvent, index: number) {
    const offset = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? candidates.length - 1 : index + offset;
    if (!offset && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    if (next === index || !candidates[next]) return;
    const buttons = indexPane?.querySelectorAll<HTMLButtonElement>('[data-wiki-entry]');
    selectEntry(candidates[next].id, false);
    buttons?.[next]?.focus({ preventScroll: true });
    buttons?.[next]?.scrollIntoView({ block: 'nearest' });
    detailPane?.scrollTo(0, 0);
  }

  function selectEntry(id: string, reveal = true) {
    if (id !== entry?.id) onNavigate(searchOrigin);
    closeTypeahead();
    selectedId = id;
    if (reveal) void revealArticle(false);
  }

  async function revealArticle(moveFocus: boolean, resetScroll = true) {
    const revision = ++articleRevision;
    await tick();
    if (revision !== articleRevision || detailPane?.closest('[hidden]')) return;
    if (resetScroll) detailPane?.scrollTo(0, 0);
    if (moveFocus || !matchMedia('(min-width: 761px) and (min-height: 570px)').matches) {
      const heading = detailPane?.querySelector<HTMLElement>('.wiki-entry-title');
      (heading ?? searchInput)?.focus({ preventScroll: true });
      if (!matchMedia('(min-width: 761px) and (min-height: 570px)').matches) {
        heading?.scrollIntoView({ block: 'start' });
      }
    }
  }
  const takenIds = $derived(
    store.draftState.mode === 'pre-draft' ? store.planIds : store.pickedIds
  );

  const budgetLeft = $derived(
    store.userCoach ? store.pointCap - store.spentFor(store.userCoach.id) : store.pointCap
  );

  const matches = $derived(
    resolved
      ? matchingPoolForWiki({
          data: store.wikiPrefs.onlyAvailable ? legalPool.filter(row => !store.draftConflict(row)) : legalPool,
          wikiDex,
          kind: resolved.kind,
          resolvedId: resolved.id,
          takenIds,
          onlyAvailable: store.wikiPrefs.onlyAvailable,
          onlyAffordable: store.wikiPrefs.onlyAffordable,
          budgetLeft,
          computedMap: store.computed,
          requiredItemFor: store.requiredItemFor,
          moveLearnsetFor: championsMdWikiMoves,
          abilityNamesFor: championsMdWikiAbilities,
        }).filter(row => resolved.kind !== 'ability' || wikiMatchesType([row], browseType))
      : []
  );

  function handleSelectMon(id: string) {
    onInspect(id);
  }
</script>

<section id="wikiDialog" aria-labelledby="wikiTitle">
  <div class="dialog-head">
    <div>
      <h2 id="wikiTitle">Draft Wiki</h2>
      <p class="wiki-subtitle">Champions Reg M-D reference.</p>
    </div>
  </div>
  <div class="dialog-body" id="wikiBody">
    {#if !wikiDex}
      {#if !store.ready && !store.initError}
        <div class="empty" role="status">Loading Wiki…</div>
      {:else}
        <div class="empty wiki-load-state">
          <p role="status">{store.wikiLoading ? 'Loading Wiki…' : 'Wiki unavailable.'}</p>
          {#if store.canRetryWiki}
            <button type="button" class="btn small" aria-disabled={store.wikiLoading} onclick={retryWiki}>Retry Wiki</button>
          {:else}
            <p>Use an offline copy with Wiki data.</p>
          {/if}
        </div>
      {/if}
    {:else}
      <div class="wiki-toolbar">
        <nav class="wiki-categories" aria-label="Wiki categories">
          {#each categories as option (option.id)}
            <button type="button" class="btn" aria-pressed={category === option.id}
              onclick={() => browseCategory(option.id)}>{option.name}</button>
          {/each}
        </nav>
        <div class="wiki-search-bar">
          {#if history.length}
            <button type="button" class="btn small" onclick={goBack}>Back to previous entry</button>
          {/if}
          <select id="wikiKindSelect" value={category} onchange={e => browseCategory(e.currentTarget.value as Category)} aria-label="Wiki category">
            <option value="pokemon">Pokémon</option>
            <option value="move">Move</option>
            <option value="ability">Ability</option>
            <option value="item">Item</option>
          </select>
          <div class="wiki-search-field">
            <input
              id="wikiSearchInput"
              bind:this={searchInput}
              class="input"
              value={query}
              oninput={e => onSearchInput(e.currentTarget.value)}
              onkeydown={searchKeys}
              onblur={closeTypeahead}
              placeholder="Search Pokémon, moves, abilities, or items"
              aria-label="Search the draft wiki"
              autocomplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showSuggestions && suggestions.length > 0}
              aria-controls={showSuggestions && suggestions.length ? 'wiki-search-suggestions' : undefined}
              aria-activedescendant={activeResult ? 'wiki-suggestion-' + activeSuggestion : undefined}
            />
            {#if showSuggestions}
              <div class="wiki-search-popup">
                {#if suggestions.length}
                <div id="wiki-search-suggestions" role="listbox" aria-label="Wiki search suggestions">
                  {#each suggestions as result, index (result.kind + ':' + result.id)}
                    <button id={'wiki-suggestion-' + index} type="button" role="option"
                      aria-selected={index === activeSuggestion} tabindex="-1"
                      onmousedown={event => event.preventDefault()} onclick={() => openSuggestion(result)}>
                      <strong>{result.name}</strong><span>{resultKinds[result.kind]}</span>
                    </button>
                  {/each}
                </div>
                {:else}
                  <p role="status">No Wiki matches.</p>
                {/if}
              </div>
            {/if}
          </div>
        </div>

      </div>
      <div class="wiki-refine" role="group" aria-label="Wiki filters">
        {#if category !== 'item'}
          <label>
            {category === 'ability' ? 'Holder type' : 'Type'}
            <select aria-label={category === 'ability' ? 'Holder type' : category === 'move' ? 'Move type' : 'Pokémon type'}
              bind:value={browseType} onchange={filterChanged}>
              <option value="">Any type</option>
              {#each category === 'move' ? moveTypes : poolTypes as type (type)}
                <option value={type}>{type}</option>
              {/each}
            </select>
          </label>
        {/if}
        {#if category === 'move'}
          <label>Category
            <select aria-label="Move category" bind:value={browseFilter} onchange={filterChanged}>
              <option value="">Any category</option>
              {#each ['Physical', 'Special', 'Status'] as option (option)}
                <option value={option}>{option}</option>
              {/each}
            </select>
          </label>
        {:else if category === 'pokemon'}
          <label>Draft status
            <select bind:value={browseFilter} onchange={filterChanged}>
              <option value="">All Pokémon</option>
              <option value="draftable">Draftable</option>
              <option value="available">Available to pick</option>
            </select>
          </label>
        {:else if category === 'ability'}
          <label>Holders
            <select bind:value={browseFilter} onchange={filterChanged}>
              <option value="">All abilities</option>
              <option value="pool">Has draft-pool holders</option>
            </select>
          </label>
        {:else}
          <label>Item use
            <select bind:value={browseFilter} onchange={filterChanged}>
              <option value="">All items</option>
              <option value="held">Seen or required in draft pool</option>
              <option value="required">Required for a draftable form</option>
            </select>
          </label>
        {/if}
        {#if filtersActive}<button type="button" class="btn small" onclick={resetFilters}>Reset filters</button>{/if}
      </div>
      <div class="wiki-workspace">
        <nav class="wiki-index" aria-label="Wiki entries" bind:this={indexPane}>
          <div class="wiki-index-label">
            <strong>{categoryName}</strong>
            <span aria-live="polite">{candidates.length} {candidates.length === 1 ? 'entry' : 'entries'}</span>
          </div>
          {#each candidates as candidate, i (candidate.id)}
            {@const candidateMon = category === 'pokemon' ? store.dataById.get(candidate.id) : undefined}
            {@const candidateMove = category === 'move' ? wikiDex.moves[candidate.id] : undefined}
            {@const holders = category === 'ability' ? abilityLinks.get(normWiki(candidate.id))?.length ?? 0 : 0}
            <button type="button" class="wiki-index-entry" data-wiki-entry={candidate.id}
              tabindex={candidate.id === entry?.id ? 0 : -1}
              aria-current={candidate.id === entry?.id ? 'true' : undefined}
              onkeydown={e => browseKeys(e, i)}
              onclick={() => selectEntry(candidate.id)}>
              {#if category === 'item'}<span class="wiki-icon"><ItemChip item={candidate.name} imageOnly lazy /></span>{/if}
              <span class="wiki-index-content">
                <strong>{candidate.name}</strong>
                {#if candidateMon || candidateMove || holders}
                  <span class="wiki-index-meta">
                    {#if candidateMon}
                      {#each typesOf(candidateMon) as type (type)}<TypeChip typeName={type} />{/each}
                      {#if candidateMon.c != null}<span>{candidateMon.c} pts</span>{/if}
                    {:else if candidateMove}
                      <TypeChip typeName={candidateMove.t} />
                      <span>{candidateMove.c}</span>
                    {:else if holders}
                      <span>{holders} {holders === 1 ? 'draft-pool holder' : 'draft-pool holders'}</span>
                    {/if}
                  </span>
                {/if}
              </span>
            </button>
          {/each}
        </nav>
        <section id="wikiResults" aria-label="Wiki entry details" bind:this={detailPane}>
          {#if mon}
            <div class="wiki-pokemon-layout">
            <div class="wiki-pokemon-main">
            <div class="detail-cell wiki-pokemon-overview">
              <div class="wiki-entry-hero">
                <SpriteIcon row={mon} kind="detail" />
                <div>
                  <div class="wiki-kicker">Pokémon</div>
                  <h3 class="wiki-entry-title" tabindex="-1">{mon.n}</h3>
                  <div class="wiki-inline">
                    {#each typesOf(mon) as type (type)}<TypeChip typeName={type} />{/each}
                    <span>{mon.c != null ? `${mon.c} pts` : 'Unpriced'}</span>
                  </div>
                </div>
              </div>
              <button type="button" class="btn small wiki-inspect" onclick={() => handleSelectMon(mon.id)}>Open Pick Inspector</button>
              {#if stats?.some(value => value > 0)}
                <h4 class="wiki-base-title">Base stats <small>0-{statScale} scale</small></h4>
                <dl class="wiki-base-stats" aria-label="Base stats">
                  {#each STAT_LABELS as label, i (label)}
                    <div>
                      <dt>{label}</dt>
                      <dd>
                        <span class="wiki-stat-track" aria-hidden="true">
                          <span style:width={100 * (stats[i] || 0) / statScale + "%"} style:background={baseStatColor(stats[i])}></span>
                        </span>
                        <strong>{stats[i] || "-"}</strong>
                      </dd>
                    </div>
                  {/each}
                </dl>
                <p class="muted"><PokemonSpeedSummary {stats} /></p>
              {/if}
              {#if abilities.length}
                <div class="wiki-inline">
                  <strong>Abilities:</strong>
                  {#each abilities as ability (ability)}
                    <button type="button" class="btn small" onclick={() => openEntry('ability', ability)}>{ability}</button>
                  {/each}
                </div>
              {/if}
            </div>
            {#if learnset.length}
              <details class="detail-cell wiki-learnset" bind:open={learnsetOpen}>
                <summary>Champions learnset ({learnset.length} moves)</summary>
                <LearnsetRows moves={learnset} onMove={move => openEntry('move', move.n, move.id)} />
              </details>
            {/if}
            </div>
            <aside class="wiki-pokemon-side" aria-label="Competitive evidence and typing">
              <section class="wiki-competitive" aria-labelledby="wiki-competitive-title">
                <h4 id="wiki-competitive-title">Competitive evidence</h4>
                <div class="wiki-usage-stats"><PokemonUsageStats row={mon} /></div>
                {#if loadingDetail}
                  <p class="muted" role="status">Loading evidence…</p>
                {:else if !showRanked}
                  <p class="muted ui-note">Moves and spreads: use Both or Ranked only.</p>
                {:else if mon.mv?.some(m => allowMove(m.name)) || mon.sdm?.some(m => allowMove(m.name)) || mon.sp?.length || mon.ts}
                  <div class="ev-threshold">
                    <label for="wiki-ev-min-pct" class="muted">Minimum observed usage</label>
                    <select id="wiki-ev-min-pct" value={String(store.evidenceMinPct)}
                      onchange={event => { store.evidenceMinPct = Number(event.currentTarget.value) || 0; }}>
                      <option value="0">0%</option>
                      <option value="5">5%</option>
                      <option value="10">10%</option>
                      <option value="20">20%</option>
                    </select>
                  </div>
                  <div class="evidence-grid">
                    <RankedSetEvidence row={mon} evMinPct={store.evidenceMinPct} kind="moves" compact {allowMove}
                      onMove={(name, key) => openEntry('move', name, 'common-' + key)} />
                    <RankedSetEvidence row={mon} evMinPct={store.evidenceMinPct} kind="spreads" compact />
                  </div>
                  <p class="muted wiki-evidence-note ui-note">Archived sets are separate from ranking scores and M-D legality.</p>
                {:else}
                  <p class="muted">No ranked moves or spreads.</p>
                {/if}
              </section>
              <div class="wiki-pokemon-coverage">{#key mon.id}<TypingCoverage row={mon} wikiDex={wikiDex} moveIds={learnset.map(move => move.id)} abilityNames={abilities} />{/key}</div>
            </aside>
            </div>
          {:else if !resolved}
            <div class="empty">
              <h3 class="wiki-entry-title" tabindex="-1">No matching entries</h3>
              <p>Try another name or clear filters.</p>
              <button type="button" class="btn small" onclick={() => { resetFilters(); setSearch(''); searchInput?.focus(); }}>Clear search and filters</button>
            </div>
          {:else if resolved.kind === 'move'}
            {@const m = resolved.entry}
            <div class="detail-cell wiki-article">
              <h3 class="wiki-entry-title" tabindex="-1">{m.n}</h3>
              <div class="wiki-inline">
                <TypeChip typeName={m.t} />
                <span><span aria-hidden="true">{MOVE_CATEGORY_GLYPHS[m.c] ?? ''}</span> {m.c}</span>
              </div>
              <p>{m.d || 'No description available.'}</p>
              <dl class="wiki-stat-grid">
                <div><dt>Base power</dt><dd>{m.bp || '-'}</dd></div>
                <div><dt>Accuracy</dt><dd>{fmtMoveAcc(m.acc)}</dd></div>
                <div><dt>PP</dt><dd>{m.pp ?? '-'}</dd></div>
                <div><dt>Priority</dt><dd>{m.pr > 0 ? '+' : ''}{m.pr ?? '-'}</dd></div>
                <div><dt>Target</dt><dd>{m.tg?.replace(/([a-z])([A-Z])/g, '$1 $2') || '-'}</dd></div>
              </dl>
            </div>
          {:else if resolved.kind === 'ability'}
            {@const a = resolved.entry}
            <div class="detail-cell wiki-article">
              <div class="wiki-kicker">Ability</div>
              <h3 class="wiki-entry-title" tabindex="-1">{a.n}</h3>
              <p>{a.d || 'No description available.'}</p>
            </div>
          {:else}
            {@const it = resolved.entry}
            <div class="detail-cell wiki-article">
              <div class="wiki-entry-hero">
                <span class="wiki-item-art"><ItemChip item={it.n} imageOnly /></span>
                <div>
                  <div class="wiki-kicker">Item</div>
                  <h3 class="wiki-entry-title" tabindex="-1">{it.n}</h3>
                </div>
              </div>
              <p>{it.d || 'No description available.'}</p>
            </div>
          {/if}

          {#if resolved}
            <div class="wiki-matches-head">
              <h4>Draft Pool Matches ({matches.length})</h4>
              <div class="wiki-filters">
                <label>
                  <input
                    type="checkbox"
                    id="wikiOnlyAvail"
                    bind:checked={store.wikiPrefs.onlyAvailable}
                  />
                  Available only
                </label>
                <label>
                  <input
                    type="checkbox"
                    id="wikiOnlyAfford"
                    bind:checked={store.wikiPrefs.onlyAffordable}
                  />
                  Affordable
                </label>
              </div>
            </div>

            <div class="wiki-match-grid">
              {#if matches.length}
                {#each matches as r (r.id)}
                  {@const sc = store.scoreFor(r.id)}
                  <button
                    type="button"
                    class="detail-cell wiki-match-btn"
                    data-wiki-select={r.id}
                    onclick={() => handleSelectMon(r.id)}
                  >
                    <div class="wiki-match-identity">
                      <SpriteIcon row={r} lazy />
                      <strong>{r.n}</strong>
                    </div>
                    <div class="wiki-match-meta">
                      <span>{#if resolved.kind === 'item' && isRequiredItem(r, resolved.id)}Required · {/if}{r.c != null ? `${r.c} pts` : 'Unpriced'} · {r.cf}</span>
                      {#if sc != null}<span>{sc.toFixed(1)} Balanced</span>{/if}
                    </div>
                    <div class="wiki-inline wiki-match-types">
                      {#each typesOf(r) as type (type)}<TypeChip typeName={type} />{/each}
                    </div>
                  </button>
                {/each}
              {:else}
                <div class="empty">No Pokémon match.</div>
              {/if}
            </div>
          {/if}
        </section>
      </div>
    {/if}
  </div>
</section>

<style>
  #wikiDialog { flex: 1; min-width: 0; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); background: var(--panel); }
  #wikiDialog .dialog-head { position: static; }
  @media (min-width: 761px) and (min-height: 570px) {
    #wikiDialog { overflow: hidden; }
  }
  #wikiTitle { margin: 0; font-size: 1.15rem; letter-spacing: 0.02em; }
  .wiki-subtitle { margin: 3px 0 0; text-transform: none; letter-spacing: normal; color: var(--muted); font-size: var(--fs-sm); }
  #wikiBody { padding-inline: var(--workspace-gutter, var(--sp-3)); overflow: auto; overscroll-behavior: contain; }
  .wiki-load-state p { margin: 0 0 var(--sp-2); }
  .wiki-load-state p:last-child { margin-bottom: 0; }
  .wiki-toolbar { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; }
  .wiki-categories, .wiki-search-bar, .wiki-inline { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .wiki-categories button { min-height: 38px; }
  .wiki-categories button[aria-pressed="true"] { color: var(--sel); border-color: var(--sel); background: var(--panel2); }
  .wiki-search-bar { flex: 1 1 20rem; min-width: 0; }
  .wiki-search-field { position: relative; flex: 1 1 12rem; min-width: 0; }
  .wiki-search-field input { width: 100%; min-width: 0; min-height: 38px; }
  .wiki-search-popup { position: absolute; z-index: 12; inset: calc(100% + 4px) auto auto 0; width: min(100%, 36rem); border: 1px solid var(--sel); background: var(--panel); box-shadow: 0 8px 22px #0005; }
  .wiki-search-popup [role=listbox] { max-height: min(290px, 42dvh); overflow-y: auto; overscroll-behavior: contain; }
  .wiki-search-popup [role=option] {
    display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
    width: 100%; border: 0; border-bottom: 1px solid var(--line); padding: 7px 9px;
    background: var(--bg); color: var(--text); font: inherit; text-align: start; cursor: pointer;
  }
  .wiki-search-popup [role=option]:is(:hover, [aria-selected=true]) { outline: 1px solid var(--sel); outline-offset: -1px; background: var(--surface-inset); }
  .wiki-search-popup strong { min-width: 0; overflow-wrap: anywhere; }
  .wiki-search-popup [role=option] span { color: var(--muted); font-size: var(--fs-xs); }
  .wiki-search-popup p { margin: 0; padding: 8px 9px; }
  #wikiKindSelect { display: none; }
  .wiki-refine {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 8px 12px;
    margin-block: 10px 12px;
    padding: 8px 10px;
    border: 1px solid var(--line2);
    background: var(--panel2);
  }
  .wiki-refine label { display: grid; min-width: 0; gap: 4px; color: var(--muted); }
  .wiki-refine select { min-height: 32px; max-width: 100%; }
  .wiki-workspace { display: grid; gap: 14px; min-height: 0; }
  .wiki-index {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 3px;
    padding: 0 6px 6px;
    max-height: clamp(104px, 27dvh, 196px);
    overflow: auto;
    scroll-padding-top: 44px;
    border: 1px solid var(--line2);
    background: var(--panel2);
  }
  .wiki-index-label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    position: sticky;
    top: 0;
    padding: 11px 7px;
    border-bottom: 1px solid var(--line2);
    background: var(--panel2);
    z-index: 1;
  }
  .wiki-index-label span { color: var(--muted); font-size: var(--fs-sm); }
  .wiki-index-entry {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: none;
    width: 100%;
    padding: 6px 8px;
    min-height: 38px;
    text-align: left;
    background: var(--panel);
    border: 1px solid transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .wiki-index-entry:hover { border-color: var(--grid); }
  .wiki-index-entry[aria-current="true"] {
    border-color: var(--sel);
    color: var(--sel);
    box-shadow: inset 3px 0 var(--sel);
  }
  .wiki-index-entry:focus-visible { outline: 2px solid var(--sel); outline-offset: -3px; }
  .wiki-index-content { display: grid; gap: 4px; min-width: 0; }
  .wiki-index-meta { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; color: var(--muted); font-size: var(--fs-xs); }
  .wiki-icon { width: 28px; height: 28px; display: grid; place-items: center; flex: none; }
  .wiki-icon :global(img) { width: 26px; height: 26px; object-fit: contain; }
  .wiki-entry-hero { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; }
  .wiki-entry-hero > div { min-width: 0; }
  .wiki-item-art { display: grid; place-items: center; width: 68px; height: 68px; background: var(--panel2); border: 1px solid var(--grid); }
  .wiki-item-art:empty { display: none; }
  .wiki-item-art :global(img) { width: 56px; height: 56px; object-fit: contain; image-rendering: pixelated; }
  .wiki-inspect { margin-top: 12px; white-space: normal; }
  #wikiResults { container-type: inline-size; min-width: 0; line-height: 1.5; overflow-wrap: anywhere; }
  #wikiResults > .detail-cell, .wiki-pokemon-overview { padding: clamp(10px, 2vw, 20px); margin-bottom: 10px; }
  .wiki-pokemon-layout { display: grid; align-items: start; gap: 12px; }
  .wiki-pokemon-main, .wiki-pokemon-overview, .wiki-pokemon-side, .wiki-pokemon-coverage { min-width: 0; }
  @container (min-width: 760px) {
    .wiki-pokemon-layout { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
  }
  .wiki-pokemon-side { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .wiki-competitive { container-type: inline-size; border: 1px solid var(--line); background: var(--bg); padding: clamp(10px, 2vw, 16px); min-width: 0; }
  .wiki-competitive h4 { margin: 0 0 8px; }
  .wiki-competitive p { margin: 8px 0 0; }
  .wiki-evidence-note { font-size: var(--fs-xs); }
  .wiki-usage-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: 6px; }
  .wiki-usage-stats :global(.v) { display: grid; align-items: start; gap: 2px; }
  .wiki-competitive .ev-threshold { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 8px; }
  .wiki-competitive .ev-threshold select { width: auto; }
  .wiki-competitive .evidence-grid { grid-template-columns: minmax(0, 1fr); }
  @container (min-width: 660px) {
    .wiki-competitive .evidence-grid:has(> :global(:nth-child(2))) {
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      align-items: start;
    }
  }
  .wiki-entry-title { margin: 0 0 8px; color: var(--sel); font-size: clamp(1.2rem, 2vw, 1.8rem); }
  .wiki-article p { margin: 10px 0; max-width: 74ch; }
  .wiki-kicker { color: var(--muted); text-transform: uppercase; }
  .wiki-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 5.5rem), 1fr)); gap: 8px; }
  .wiki-stat-grid div { padding: 7px; border: 1px solid var(--line2); }
  .wiki-stat-grid dt { color: var(--muted); }
  .wiki-stat-grid dd { margin: 0; font-weight: bold; }
  .wiki-base-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; margin: 14px 0 5px; }
  .wiki-base-title small { color: var(--muted); font-size: inherit; font-weight: normal; }
  .wiki-base-stats { display: grid; gap: 3px; margin: 0; }
  .wiki-base-stats > div { display: grid; grid-template-columns: 4ch minmax(0, 1fr); align-items: center; gap: 8px; }
  .wiki-base-stats dd { display: grid; grid-template-columns: minmax(0, 1fr) 3.5ch; gap: 9px; align-items: center; margin: 0; }
  .wiki-base-stats strong { text-align: end; font-variant-numeric: tabular-nums; }
  .wiki-stat-track { height: 8px; border: 1px solid var(--line2); background: var(--surface-inset); }
  .wiki-stat-track > span { display: block; height: 100%; }
  .wiki-learnset { min-width: 0; padding: var(--sp-3); }
  .wiki-learnset summary { cursor: pointer; color: var(--item); font-weight: bold; padding: 5px 0; }
  .wiki-match-identity { display: grid; grid-template-columns: 42px minmax(0, 1fr); align-items: center; gap: 8px; }
  .wiki-match-identity strong { overflow-wrap: anywhere; line-height: 1.2; }
  .wiki-match-meta { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 6px; color: var(--muted); }
  .wiki-match-types { margin-top: 5px; }
  .wiki-matches-head, .wiki-filters { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
  .wiki-matches-head { justify-content: space-between; margin-block: 14px 8px; }
  .wiki-matches-head h4 { margin: 0; }
  .wiki-match-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: 8px; }
  .wiki-match-grid .empty { grid-column: 1 / -1; }
  .wiki-match-btn { display: grid; align-content: start; min-width: 0; text-align: left; cursor: pointer; color: inherit; font: inherit; min-height: 48px; white-space: normal; }
  .wiki-match-btn:is(:focus-visible, :hover) { border-color: var(--sel); }
  @media (min-width: 761px) and (min-height: 570px) {
    #wikiBody { display: flex; flex-direction: column; overflow: hidden; }
    .wiki-workspace { flex: 1; grid-template-columns: clamp(13rem, 24%, 22rem) minmax(0, 1fr); }
    .wiki-index { max-height: none; scrollbar-gutter: stable; }
    #wikiResults { overflow: auto; scrollbar-gutter: stable; padding-right: 4px; }
  }
  @media (max-width: 550px) {
    .wiki-subtitle, .wiki-categories { display: none; }
    #wikiKindSelect { display: block; }
    .wiki-search-field { flex-basis: 10rem; }
    .wiki-refine { column-gap: 8px; }
    .wiki-refine label { flex: 1 1 100px; }
    .wiki-refine select { width: 100%; }
    .wiki-match-btn { min-height: 54px; }
    .wiki-entry-title { scroll-margin-top: calc(var(--planner-chrome) + 10px); }
  }
  :global(.wiki-stats) {
    display: grid;
    gap: 2px;
    margin-top: 6px;
  }
  :global(.wiki-stats .bar-row) {
    grid-template-columns: 4ch minmax(8ch, 1fr) 5ch;
  }
  :global(.link-btn) {
    border: 0;
    background: transparent;
    color: var(--item);
    padding: 0;
    font: inherit;
    cursor: pointer;
    text-align: left;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  :global(.link-btn:hover) {
    color: var(--sel);
    text-decoration: underline;
  }
</style>
