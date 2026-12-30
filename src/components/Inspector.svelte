<script lang="ts">
  import { publicProfile } from '../lib/profile.ts';
  import { roleLabel } from '../lib/roleLabel.ts';
  import { SvelteDate, SvelteMap } from 'svelte/reactivity';
  import type { CompactRow, RoleProfileEntry } from '../../shared/types.ts';
  import {
    roleProfileOf,
    typesOf,
    valueStatus,
  } from '../../shared/scoring.ts';
  import {
    fetchLiveBattleData,
    liveAvailabilityReason,
    safeWebUrl,
    type LiveCacheEntry,
    type LiveFormat,
  } from '../lib/live.ts';
  import { mergeRankedEvidence, fmtSample, clampPct, rankedEvidenceText } from '../lib/competitiveEvidence.ts';
  import { store } from '../lib/state.svelte.ts';
  import { STAT_LABELS, baseStatColor, pokemonBaseStats } from '../lib/wiki.ts';
  import { championsMdWikiAbilities } from '../lib/championsMdWiki.ts';
  import PokemonSpeedSummary from './PokemonSpeedSummary.svelte';
  import PokemonUsageStats from './PokemonUsageStats.svelte';
  import RankedSetEvidence from './RankedSetEvidence.svelte';
  import LearnsetRows from './LearnsetRows.svelte';
  import { championsLearnsetRows } from '../lib/learnsetRows.ts';
  import ItemChip from './ItemChip.svelte';
  import SpriteIcon from './SpriteIcon.svelte';
  import { roleGroup } from '../lib/rolePreview.ts';
  import TypeChip from './TypeChip.svelte';
  import TypingCoverage from './TypingCoverage.svelte';
  import ScoutingPeers from './ScoutingPeers.svelte';
  import RoleShortlistPicker from './RoleShortlistPicker.svelte';

  let { onOpenScout, onReviewPick }: { onOpenScout?: (role?: string) => void; onReviewPick?: (id: string) => void } = $props();
  let lastShortlist = $state('');
  let shortlistStatus = $state('');

  const CONF_LABELS: Record<string, string> = {
    A: 'High',
    B: 'Good',
    'B-': 'Moderate',
    'C+': 'Fair',
    C: 'Fair',
    D: 'Low',
    E: 'Very Low',
    Unknown: 'None',
  };

  let learnsetFilter = $state('');
  let liveFormat = $state<LiveFormat>('Doubles');
  let liveEntry = $state<LiveCacheEntry | null>(null);
  let liveStatus = $state<{ text: string; bad: boolean; ok: boolean }>({
    text: '',
    bad: false,
    ok: false,
  });
  let liveLoading = $state(false);

  let activeAbort: AbortController | null = null;
  let lastSelectedId = $state<string | null>(null);

  const row = $derived(store.selectedRow);

  $effect(() => {
    const nextId = row?.id ?? null;
    if (nextId !== lastSelectedId) {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
      lastSelectedId = nextId;
      lastShortlist = '';
      shortlistStatus = '';
      learnsetFilter = '';
      liveFormat = 'Doubles';
      liveEntry = null;
      liveLoading = false;
      const avail = liveAvailabilityReason(row);
      liveStatus = { text: avail.message, bad: false, ok: false };
    }
    return () => {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
    };
  });

  function fmtNum(val: number | null | undefined, digits = 1): string {
    return val == null || !Number.isFinite(Number(val)) ? '—' : Number(val).toFixed(digits);
  }

  function buildTakeaway(mon: CompactRow): string {
    if (mon.cf === 'Unknown') {
      return 'Unscored: eligibility or evidence missing.';
    }
    const parts: string[] = [];
    const surplus = store.scoreFor(mon.id, 'surplus');
    if (surplus != null && mon.c != null) {
      if (surplus >= 6) parts.push(`Strong value for ${mon.c} pts (+${surplus.toFixed(1)} vs tier avg)`);
      else if (surplus >= 1.5) parts.push(`Above-average value for ${mon.c} pts`);
      else if (surplus <= -6) parts.push(`Below-average value for ${mon.c} pts (${surplus.toFixed(1)} vs tier avg)`);
      else parts.push(`Fair value for ${mon.c} pts`);
    }
    const profile = roleProfileOf(mon);
    const primaries = profile.filter(r => r.evidence?.kind === 'submitted');
    if (primaries.length >= 2) parts.push(`${primaries.length} submitted roles`);
    if (['D', 'E'].includes(mon.cf)) parts.push(`low confidence (${mon.cf})`);
    return parts.length ? `${parts.join(' · ')}.` : 'Balanced depth option.';
  }

  const isOfflineBundle = $derived(
    typeof window !== 'undefined' && Boolean(window.offlineBundle)
  );
  const turn = $derived(store.currentTurn);

  const draftError = $derived.by(() => {
    if (!row) return null;
    if (store.draftState.mode === 'pre-draft') return store.validatePlanAdd(row);
    if (turn) return store.validatePick(row, turn.coachIndex);
    return 'The draft is complete.';
  });

  const canDraft = $derived(!draftError);
  const actionLabel = $derived.by(() => {
    if (store.draftState.mode === 'pre-draft') return 'Add to planning roster';
    if (turn) return `Review pick for ${store.draftState.coaches[turn.coachIndex]?.name ?? 'Coach'}`;
    return 'Draft complete';
  });

  const types = $derived(row ? typesOf(row) : []);

  const inCompare = $derived(row ? (store.draftState.compareIds || []).includes(row.id) : false);

  const balancedScore = $derived(row ? store.scoreFor(row.id, 'balanced') : null);
  const surplus = $derived(row ? store.scoreFor(row.id, 'surplus') : null);
  const tierAvg = $derived(row ? store.scoreFor(row.id, 'tierAvg') : null);
  const rawVpp = $derived(row ? store.scoreFor(row.id, 'value') : null);
  const takeaway = $derived(row ? buildTakeaway(row) : '');

  const lm = $derived(row ? store.rankingMetric(row) : null);

  const evidenceSources = $derived(row ? store.rankingSources(row) : []);
  const evidenceUse = $derived.by(() => {
    const ranked = evidenceSources.find(source => source.source === 'Ranked');
    const tournament = evidenceSources.find(source => source.source === 'Tournament');
    if (store.evidenceLens === 'combined' && ranked && tournament && tournament.m == null && tournament.p == null) {
      return ranked.m != null || ranked.p != null ? 'Score uses ranked data only.' : 'No verified score data.';
    }
    if (store.evidenceLens === 'combined' && ranked && tournament && ranked.m == null && tournament.m != null) {
      return 'Score uses tournament data only.';
    }
    return '';
  });
  const shortEvidenceStatus: Readonly<Record<string, string>> = {
    'No verified current-format tournaments': 'None verified',
    'No exact-form tournament sample': 'No exact-form sample',
    'Current ranked outcomes; historical usage': 'Current results; older usage',
    'Current-format ranked sample': 'Current sample',
    'Historical ranked context': 'Historical',
    'Ladder rank; sample not disclosed': 'Rank only',
    'Observed tournament usage': 'Usage observed',
    'Measured zero usage': '0% observed usage',
  };
  const sampled = $derived((store.configMeta?.competitiveRefresh as import('../../shared/types.ts').PublicCompetitiveRefresh | undefined)?.inGame);
  const exactSet = $derived(row ? sampled?.observations.find(entry => entry.id === row?.sd) : undefined);
  const setLabels: Record<string,string> = {move:'Move',held_item:'Item',ability:'Ability',
    stat_alignment:'Nature',stat_points:'Stat points',teammate:'Teammate'};
  const showRanked = $derived(publicProfile || store.evidenceLens !== 'tournament');
  const showTournament = $derived(store.evidenceLens !== 'smogon');
  const tournamentSources = $derived([
    ['Limitless', store.selectedTournaments?.limitless],
    ['Pokédata', store.selectedTournaments?.pokedata],
  ] as const);

  const scoreBars = $derived.by(() => {
    if (!row || !lm) return [];
    const eff = store.scoreFor(row.id, 'efficiency');
    return [
      { label: 'Meta', val: lm.m },
      { label: 'Win', val: lm.p },
      { label: 'Role', val: publicProfile ? null : row.r },
      { label: 'Eff.', val: eff },
    ].filter((b): b is { label: string; val: number } =>
      b.val != null && Number.isFinite(Number(b.val))
    );
  });

  let rolePeers = $state<{ openForRole(role: string): void } | undefined>();
  const profile = $derived(row ? roleProfileOf(row) : []);
  const savedRoles = $derived(row ? Object.entries(store.draftState.roleChains)
    .filter(([, ids]) => ids.includes(row!.id)).map(([role]) => role) : []);
  function reportRoleSave(roles: string[]) {
    if (!row) return;
    lastShortlist = roles[0] ?? '';
    shortlistStatus = 'Saved ' + row.n + ' to ' + (roles.length ? roles.map(roleLabel).join(', ') : 'Watchlist') + '.';
  }

  function reportRoleRemoval(role: string) {
    if (!row) return;
    if (lastShortlist === role) lastShortlist = savedRoles.find(name => name !== role) ?? '';
    shortlistStatus = 'Removed ' + row.n + ' from ' + roleLabel(role) + '.';
  }

  function saveRole(role: string) {
    if (!row) return;
    const added = store.saveToRoleShortlists(row.id, [role]);
    if (added.length) reportRoleSave(added);
  }

  const groupedProfile = $derived.by(() => {
    const groups = new SvelteMap<string, RoleProfileEntry[]>();
    for (const entry of profile) {
      const group = roleGroup(entry.role);
      groups.set(group, [...(groups.get(group) ?? []), entry]);
    }
    return [...groups];
  });

  function evidenceLabel(entry: RoleProfileEntry): string {
    const evidence = entry.evidence;
    if (evidence?.kind === 'submitted' && evidence.count && evidence.sample && evidence.count <= evidence.sample) {
      return `${evidence.count}/${evidence.sample} builds`;
    }
    if (evidence?.kind === 'capability') return 'Capability';
    if (evidence?.kind === 'submitted') return 'Submitted';
    return 'Custom rule';
  }

  const surplusBadge = $derived.by(() => {
    if (surplus == null) return '—';
    const tag =
      surplus >= 6
        ? 'Steal'
        : surplus >= 1.5
          ? 'Good'
          : surplus <= -6
            ? 'Overpriced'
            : 'Fair';
    return `${tag} (${surplus >= 0 ? '+' : ''}${surplus.toFixed(1)})`;
  });

  const surplusTip = $derived.by(() => {
    if (!row || surplus == null) return 'Requires numeric cost and score';
    return `Score vs. average Pokémon at ${row.c}±1 pts (tier avg ${tierAvg?.toFixed(1) ?? '—'}). Raw score/pt: ${fmtNum(rawVpp, 2)}`;
  });

  const confLabel = $derived(row ? CONF_LABELS[row.cf || 'Unknown'] || 'Unknown' : 'Unknown');
  const baseStats = $derived(row ? pokemonBaseStats(store.wikiDex, row.id, row) : null);
  const abilities = $derived(row ? [...championsMdWikiAbilities(row)] : []);
  const learnset = $derived(row ? championsLearnsetRows(row, store.wikiDex) : []);
  const filteredLearnset = $derived.by(() => {
    const q = learnsetFilter.trim().toLowerCase();
    return q ? learnset.filter(move => move.n.toLowerCase().includes(q)) : learnset;
  });

  const evMinPct = $derived(Number(store.evidenceMinPct) || 0);
  const partnerEvidence = $derived(mergeRankedEvidence(row?.tm8, (row?.sdp || [])
    .map(m => ({ name: m.name, win: m.win, sample: m.observations })), evMinPct));
  const filteredItems = $derived(
    (row?.it || [])
      .filter(e => e && e.name !== 'Other' && e.name !== 'nothing' && (e.pct == null || Number(e.pct) >= evMinPct))
      .slice(0, 8)
  );
  const filteredAbilities = $derived(
    (row?.ab || [])
      .filter(e => e && e.name !== 'Other' && e.name !== 'nothing' && (e.pct == null || Number(e.pct) >= evMinPct))
      .slice(0, 8)
  );
  const hasEvidenceBlocks = $derived(Boolean(row && (
    row.mv?.length || row.sdm?.length || row.tm || row.cm || row.it?.length ||
    row.ti || row.ab?.length || row.ta || row.sp?.length || row.ts ||
    row.tm8?.length || row.sdp?.length || row.tt || row.cp || row.cnt?.length ||
    row.mcov || row.u != null || row.vc?.[1] != null
  )));

  const showdownUrl = $derived(row ? safeWebUrl(row.su) : '');
  const smogonUrl = $derived(row ? safeWebUrl(row.uu) : '');
  const liveAvail = $derived(liveAvailabilityReason(row));
  const liveBtnLabel = $derived(
    !row?.sd ? 'No Showdown ID' : !liveAvail.ok ? 'Unavailable (Mega form)' : 'Fetch current data'
  );

  function handleLiveFormatChange() {
    liveEntry = null;
    liveStatus = { text: 'Format changed. Fetch again.', bad: false, ok: false };
  }

  async function handleFetchLive() {
    if (!row) return;
    if (!liveAvail.ok) {
      liveStatus = {
        text: liveAvail.message,
        bad: liveAvail.state === 'no-showdown-id',
        ok: false,
      };
      return;
    }
    if (activeAbort) activeAbort.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const requestedId = row.id;
    const requestedFormat = liveFormat;
    liveLoading = true;
    liveStatus = { text: `Fetching ${row.n} ${requestedFormat} data…`, bad: false, ok: false };
    try {
      const { entry, fromCache } = await fetchLiveBattleData(row, requestedFormat, {
        signal: controller.signal,
      });
      if (store.selectedRow?.id !== requestedId || liveFormat !== requestedFormat) return;
      liveEntry = entry;
      if (fromCache) {
        liveStatus = {
          text: `Loaded from 30-minute cache · ${new SvelteDate(entry.fetchedAt).toLocaleTimeString()}`,
          bad: false,
          ok: true,
        };
      } else {
        const d = entry.data;
        liveStatus = {
          text: `Loaded ${d.pokemon || row.n} · ${d.season || 'Unknown season'} · ${d.format || requestedFormat}${d.groups.length ? '' : ' · no rows'}`,
          bad: false,
          ok: true,
        };
      }
    } catch (err) {
      if (store.selectedRow?.id !== requestedId) return;
      const msg = err instanceof Error ? err.message : String(err);
      const formatted = msg.startsWith('The request timed out') ? msg : `Live lookup failed: ${msg}`;
      liveStatus = { text: formatted, bad: true, ok: false };
    } finally {
      if (activeAbort === controller) activeAbort = null;
      if (store.selectedRow?.id === requestedId) {
        liveLoading = false;
      }
    }
  }

  function handleDraftAction() {
    if (store.draftState.mode === 'pre-draft') {
      store.addToPlan();
    } else if (row && turn) {
      onReviewPick?.(row.id);
    }
  }
</script>

<div id="inspector" data-selected-id={row?.id ?? ''}>
  {#if !row}
    <div class="empty">Select a Pokémon.</div>
  {:else}
    {#key row.id}
      <div class="detail-hero">
        <SpriteIcon {row} kind="detail" />
        <div class="detail-hero-text">
          <div class="detail-title">{row.n}</div>
          <div class="muted detail-sub">
            {#if row.n !== row.s}<span>{row.s} ·</span>{/if}
            {#if types.length}
              {#each types as t (t)}<TypeChip typeName={t} />{/each}
            {:else}
              <span>Unknown types</span>
            {/if}
          </div>
          {#if store.requiredItemFor(row)}
            <div class="hero-item-row">
              <span class="muted">Item:</span> <ItemChip item={store.requiredItemFor(row)} />
            </div>
          {/if}
        </div>
      </div>

      <div class="inspector-primary-wrap">
        <button
          id="draftSelected"
          type="button"
          class="btn primary inspector-draft-cta"
          disabled={!canDraft}
          onclick={handleDraftAction}
        >
          {actionLabel}
        </button>
        {#if draftError}
          <div class="error">{draftError}</div>
        {/if}
      </div>

      <div class="inspector-actions">
        {#key row.id}<RoleShortlistPicker {row} {profile} {savedRoles} onSaved={reportRoleSave} onRemoved={reportRoleRemoval} />{/key}
        {#if onOpenScout && savedRoles.length}
          {@const role = savedRoles.includes(lastShortlist) ? lastShortlist : savedRoles[0]}
          <button type="button" class="btn small" onclick={() => onOpenScout?.(role)}>View {roleLabel(role)} shortlist</button>
        {/if}
        <button
          type="button"
          class="btn small"
          id="toggleCompareBtn"
          class:primary={inCompare}
          onclick={() => store.toggleCompare(row.id)}
        >
          {inCompare ? 'Unpin from Compare' : 'Pin for Compare'}
        </button>
      </div>

      {#if shortlistStatus}<p class="shortlist-status" role="status">{shortlistStatus}</p>{/if}

      <div class="score-strip">
        <div
          class="score-stat hero"
          title="Balanced score (0–100) uses the catalog role rating. Set-based roles inform teammates and Compare."
        >
          <div class="k">Score</div>
          <div class="v">{fmtNum(balancedScore)}</div>
          <div class="sub">{row.c != null ? `${row.c} pts` : 'Unpriced'}</div>
        </div>
        <ScoutingPeers {row} bind:this={rolePeers} />
      </div>

      <div class="takeaway-box">
        <strong>Takeaway:</strong> {takeaway}
      </div>

      {#if !baseStats && !abilities.length && !learnset.length}
        {#if !store.wikiDex}
          <div class="muted" style="margin-top:6px">Loading Pokédex…</div>
        {/if}
      {:else}
        <details class="evidence-panel" open>
          <summary>Stats, speed &amp; abilities</summary>
          {#if baseStats}
            <div class="wiki-stats">
              {#each baseStats as val, i (STAT_LABELS[i])}
                {@const statPct = Math.min(100, Math.round((Number(val) / 180) * 100))}
                <div class="bar-row">
                  <span class="bar-label">{STAT_LABELS[i]}</span>
                  <span class="meter-track">
                    <span
                      class="meter-fill"
                      style:width="{statPct}%"
                      style:background={baseStatColor(Number(val))}
                    ></span>
                  </span>
                  <span class="bar-val">{val}</span>
                </div>
              {/each}
              <div class="muted" style="margin-top:4px">
                <PokemonSpeedSummary stats={baseStats} />
              </div>
            </div>
          {/if}
          {#if abilities.length}
            <div class="abilities-row">
              <span class="muted">Abilities:</span>
              {#each abilities as ab (ab)}
                <button
                  type="button"
                  class="btn small"
                  data-wiki-kind="ability"
                  data-wiki-key={ab}
                  onclick={() => store.openWikiDialog('ability', ab)}
                >
                  {ab}
                </button>
              {/each}
            </div>
          {/if}
        </details>
      {/if}

      <TypingCoverage {row} wikiDex={store.wikiDex} {showRanked} />

      <div class="detail-grid">
        <div class="detail-cell" title={surplusTip}>
          <div class="k">Value vs tier</div>
          <div class="v">{surplusBadge}</div>
        </div>
        {#if publicProfile}
        <div class="detail-cell" title={lm?.evidenceNote}>
          <div class="k">Scoring evidence</div>
          <div class="v">{balancedScore == null ? 'Unscored' : lm?.evidenceStatus ?? 'Observed'}</div>
        </div>
        {:else}
        <div class="detail-cell">
          <div class="k">{publicProfile ? 'Historical value evidence' : 'Ranked value evidence'}</div>
          <div class="v">{valueStatus(row, store.computed)}</div>
        </div>
        <div class="detail-cell" title="Confidence reflects the archived ranked sample size and usage reliability">
          <div class="k">{publicProfile ? 'Historical confidence' : 'Confidence'}</div>
          <div class="v">
            {confLabel} ({row.cf || 'Unknown'}){row.sb && row.sb !== 'none' ? ` · ${row.sb}` : ''}
          </div>
        </div>
        {/if}
        <PokemonUsageStats {row} />
      </div>

      {#if evidenceUse}<p class="score-evidence-note muted">{evidenceUse}</p>{/if}
      {#if scoreBars.length}
        <div class="score-bars">
          <div class="score-bars-title">Score Breakdown (0–100)</div>
          {#each scoreBars as bar (bar.label)}
            {@const pctVal = clampPct(bar.val)}
            <div class="bar-row">
              <span>{bar.label}</span>
              <div class="meter-track">
                <div class="meter-fill" style:width="{pctVal.toFixed(0)}%"></div>
              </div>
              <span class="bar-val">{pctVal.toFixed(1)}</span>
            </div>
          {/each}
        </div>
      {/if}

      <section class="role-profile" aria-label="Scouting roles">
        <div class="role-group-label">Scouting roles</div>
        {#if !profile.length}
          <div class="muted">No role data available.</div>
        {:else}
          <p class="role-legend muted ui-note">Build counts are observed. Capability is possible.</p>
          <div class="scouting-role-groups">
            {#each groupedProfile as [group, entries] (group)}
              <details class="scouting-role-group" open>
                <summary>{group} ({entries.length})</summary>
                <ul>
                  {#each entries as entry (entry.role)}
                    <li class="scouting-role-entry">
                      <div class="scouting-role-top">
                        <button class="link-btn role-peer-link" type="button" aria-haspopup="dialog" aria-label={`Compare peers for ${roleLabel(entry.role)}`} onclick={() => rolePeers?.openForRole(entry.role)}>{roleLabel(entry.role)}</button>
                        <span class="role-evidence" class:observed={entry.evidence?.kind === 'submitted'}>{evidenceLabel(entry)}</span>
                        <button type="button" class="btn small role-save"
                          disabled={savedRoles.includes(entry.role)}
                          aria-label={savedRoles.includes(entry.role) ? 'Saved to ' + roleLabel(entry.role) : 'Save to ' + roleLabel(entry.role)}
                          onclick={() => saveRole(entry.role)}>{savedRoles.includes(entry.role) ? 'Saved' : 'Save'}</button>
                      </div>
                      {#if entry.evidence?.reasons?.length}
                        <span class="muted">{entry.evidence.reasons.join(', ')}</span>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </details>
            {/each}
          </div>
        {/if}
      </section>

      {#if exactSet && sampled}
        <details class="evidence-panel" data-in-game-set>
          <summary>In-game set sample · {sampled.generated}{sampled.held ? ' (last good)' : ''}</summary>
          <p class="muted">Most common per category, not one set or a win rate. Battle data provided by
            <a href="https://championsbattledata.com/">Pokémon Champions Battle Data</a>.</p>
          <dl class="detail-grid">
            {#each Object.entries(exactSet.summaries) as [kind, entry] (kind)}
              <div class="detail-cell"><dt class="k">{setLabels[kind]}</dt><dd class="v">{entry.name} · {entry.pct}%</dd></div>
            {/each}
          </dl>
        </details>
      {/if}

      {#if learnset.length}
        <details class="evidence-panel inspector-learnset">
          <summary>Full learnset ({learnset.length} moves)</summary>
          <input
            id="learnsetFilterInput"
            class="input"
            bind:value={learnsetFilter}
            placeholder="Filter {row.n} moves."
            aria-label="Filter {row.n} learnset moves"
          />
          {#if filteredLearnset.length}
            <LearnsetRows moves={filteredLearnset} onMove={move => store.openWikiDialog('move', move.n)} />
          {:else}
            <p class="muted">No matching moves.</p>
          {/if}
        </details>
      {/if}

      {#if !row._evLoaded && !isOfflineBundle}
        <div class="muted" style="margin-top:6px">Loading evidence…</div>
      {:else}
        <details class="evidence-panel" data-evidence-panel open>
          <summary>Competitive evidence</summary>
          {#if evidenceSources.some(source => source.evidenceStatus)}
            <ul class="evidence-brief" aria-label="Evidence at a glance">
              {#each evidenceSources as source (source.source)}
                {#if source.evidenceStatus}
                  <li title={source.evidenceStatus}>{source.source}: <strong>{shortEvidenceStatus[source.evidenceStatus] ?? source.evidenceStatus}{source.evidenceNote?.startsWith('Base/Mega family aggregate') ? ' · family' : ''}</strong></li>
                {/if}
              {/each}
            </ul>
            <details class="evidence-sources ui-note">
              <summary>Sources &amp; scope</summary>
              <p>Dates and regulations may differ. Tournament sets and ranked battles stay separate.</p>
              <ul>
                {#each evidenceSources as source (source.source)}
                  {#if source.evidenceStatus}
                    <li><strong>{source.source}:</strong> {source.evidenceStatus}{source.evidenceNote ? '. ' + source.evidenceNote : ''}</li>
                  {/if}
                {/each}
              </ul>
              {#if showTournament}
                <p>Team usage and set results only. Historical or unverified events are not current-format results.</p>
                {#if tournamentSources.some(([, snapshot]) => snapshot)}
                  <p><strong>Tournament sample for the selected format</strong></p>
                  <ul>
                    {#each tournamentSources as [name, snapshot] (name)}
                      {#if snapshot}
                        <li>{name} · {snapshot.format || 'regulation unconfirmed'}{snapshot.teams != null ? ` · ${fmtSample(snapshot.teams)} teams` : ''}</li>
                      {/if}
                    {/each}
                  </ul>
                {/if}
              {/if}
              {#if publicProfile}<p>Archived set details below are separate from the selected score evidence.</p>{:else if showRanked}<p>Ranked usage and win rates may use different snapshots.</p>{/if}
            </details>
          {/if}
          {#if showRanked && hasEvidenceBlocks}
            <div class="ev-threshold">
              <label for="evMinPct" class="muted">Min. usage</label>
              <select
                id="evMinPct"
                aria-label="Minimum observed usage"
                value={String(evMinPct)}
                onchange={e => {
                  store.evidenceMinPct = Number(e.currentTarget.value) || 0;
                }}
              >
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="10">10%</option>
                <option value="20">20%</option>
              </select>
            </div>

            <div class="evidence-grid">
              <RankedSetEvidence {row} {evMinPct} kind="moves" onMove={name => store.openWikiDialog('move', name)} />

              {#if row.it?.length}
                <div class="evidence-item">
                  <div class="k">Common items</div>
                  <div class="v">
                    {#if filteredItems.length}
                      {#each filteredItems as it (it.name)}
                        {@const pctVal = clampPct(it.pct)}
                        <div class="bar-row">
                          <span class="bar-label">
                            <button
                              type="button"
                              class="link-btn"
                              data-wiki-kind="item"
                              data-wiki-key={it.name}
                              onclick={() => store.openWikiDialog('item', it.name)}
                            >
                              <ItemChip item={it.name} />
                            </button>
                          </span>
                          <div class="meter-track"><div class="meter-fill" style:width="{pctVal.toFixed(0)}%"></div></div>
                          <span class="bar-val">
                            {it.pct == null
                              ? 'no data'
                              : `${Number(it.pct).toFixed(1)}%${it.n ? ` (${fmtSample(Number(it.n))})` : ''}`}
                          </span>
                        </div>
                      {/each}
                    {:else}
                      <span class="muted">No data</span>
                    {/if}
                  </div>
                </div>
              {:else if row.ti}
                <div class="evidence-item">
                  <div class="k">Common items</div>
                  <div class="v">{row.ti}</div>
                </div>
              {/if}

              {#if row.ab?.length}
                <div class="evidence-item">
                  <div class="k">Common abilities</div>
                  <div class="v">
                    {#if filteredAbilities.length}
                      {#each filteredAbilities as ab (ab.name)}
                        {@const pctVal = clampPct(ab.pct)}
                        <div class="bar-row">
                          <span class="bar-label">
                            <button
                              type="button"
                              class="link-btn"
                              data-wiki-kind="ability"
                              data-wiki-key={ab.name}
                              onclick={() => store.openWikiDialog('ability', ab.name)}
                            >
                              {ab.name}
                            </button>
                          </span>
                          <div class="meter-track"><div class="meter-fill" style:width="{pctVal.toFixed(0)}%"></div></div>
                          <span class="bar-val">
                            {ab.pct == null
                              ? 'no data'
                              : `${Number(ab.pct).toFixed(1)}%${ab.n ? ` (${fmtSample(Number(ab.n))})` : ''}`}
                          </span>
                        </div>
                      {/each}
                    {:else}
                      <span class="muted">No data</span>
                    {/if}
                  </div>
                </div>
              {:else if row.ta}
                <div class="evidence-item">
                  <div class="k">Common abilities</div>
                  <div class="v">{row.ta}</div>
                </div>
              {/if}

              <RankedSetEvidence {row} {evMinPct} kind="spreads" />

              {#if row.tm8?.length || row.sdp?.length || row.tt || row.cp}
                <div class="evidence-item">
                  <div class="k" title="Co-usage does not prove synergy">Observed partners</div>
                  <div class="v">
                    {#if partnerEvidence.length}
                      {#each partnerEvidence.slice(0, 12) as partner (partner.key)}
                        <div class="source-evidence-row">
                          <span>{partner.name}</span>
                          <span class="muted">{rankedEvidenceText(partner)}</span>
                        </div>
                      {/each}
                    {:else if !row.tm8?.length && !row.sdp?.length}
                      {#if row.tt}<div>Observed: {row.tt}</div>{/if}
                      {#if row.cp}<div>Team win: {row.cp}</div>{/if}
                    {:else}
                      <span class="muted">No partners meet min. usage.</span>
                    {/if}
                  </div>
                </div>
              {/if}

              {#if row.cnt?.length}
                <div class="evidence-item">
                  <div class="k">Checks &amp; Counters (n / p / d)</div>
                  <div class="v">
                    {#each row.cnt.slice(0, 6) as c (c.name)}
                      {@const pPct = clampPct(Number(c.p) * 100)}
                      <div class="bar-row">
                        <span class="bar-label">{c.name}</span>
                        <div class="meter-track"><div class="meter-fill" style:width="{pPct.toFixed(0)}%"></div></div>
                        <span class="bar-val">{pPct.toFixed(1)}%</span>
                      </div>
                      <div class="muted">
                        n={Number(c.n).toLocaleString()}{c.d != null ? ` d=${(Number(c.d) * 100).toFixed(1)}%` : ''}
                      </div>
                    {/each}
                    <div class="muted" style="margin-top:3px">
                      p = KO+switch-out %, d = direct KO %, n = matchup sample
                    </div>
                  </div>
                </div>
              {/if}

              {#if row.mcov || row.u != null || (Array.isArray(row.vc) && row.vc[1] != null)}
                {@const vcPct = Array.isArray(row.vc) && row.vc[1] != null ? clampPct(row.vc[1]) : null}
                <div class="evidence-item">
                  <div class="k">Ranked viability</div>
                  <div class="v">
                    {#if vcPct != null && row.vc}
                      <div class="bar-row">
                        <span class="bar-label">Viability ceiling</span>
                        <div class="meter-track"><div class="meter-fill" style:width="{vcPct.toFixed(0)}%"></div></div>
                        <span class="bar-val">{row.vc[1]} ({fmtSample(row.vc[0] || 0)})</span>
                      </div>
                    {/if}
                    {#if row.mcov}
                      <div class="muted" style="margin-top:4px">
                        {row.mcov}{row.rc != null
                          ? ` · n=${Number(row.rc).toLocaleString()}`
                          : row.mraw != null
                            ? ` · n=${Number(row.mraw).toLocaleString()}`
                            : ''}
                      </div>
                    {/if}
                    {#if row.ec?.championsLadderRank}
                      {@const ladderTotal = Number(row.ec.championsLadderTotal) || 0}
                      <div class="muted" style="margin-top:4px">
                        Champions ladder #{row.ec.championsLadderRank} of {ladderTotal.toLocaleString()}
                        {ladderTotal > 0 ? ` · top ${Math.ceil((row.ec.championsLadderRank / ladderTotal) * 100)}%` : ''}
                      </div>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>
          {:else if showRanked}
            <div class="evidence-empty">No ranked movesets.</div>
          {/if}

          {#if showRanked && (showdownUrl || smogonUrl)}
            <div class="evidence-links">
              {#if showdownUrl}
                <a href={showdownUrl} target="_blank" rel="noopener noreferrer">Showdown details</a>
              {/if}
              {#if smogonUrl}
                <a href={smogonUrl} target="_blank" rel="noopener noreferrer">Smogon usage</a>
              {/if}
            </div>
          {/if}
        </details>
      {/if}

      {#if showRanked}
      <details class="evidence-panel" data-live-panel data-pokemon={row.id}>
        <summary>Refresh ranked battle data</summary>
        <p class="help">
          Champions Battle Data · 30-minute cache
        </p>
        <div class="live-controls">
          <div class="field">
            <label for="liveFormat">Format</label>
            <select id="liveFormat" bind:value={liveFormat} onchange={handleLiveFormatChange}>
              <option value="Doubles">Doubles</option>
              <option value="Singles">Singles</option>
            </select>
          </div>
          <button
            id="fetchLive"
            class="btn"
            type="button"
            disabled={!liveAvail.ok || liveLoading}
            onclick={handleFetchLive}
          >
            {liveBtnLabel}
          </button>
        </div>
        <div
          id="liveStatus"
          class="live-status"
          class:bad={liveStatus.bad}
          class:ok={liveStatus.ok}
          role="status"
          aria-live="polite"
        >
          {liveStatus.text || liveAvail.message}
        </div>
        <div id="liveResults">
          {#if liveEntry}
            {@const d = liveEntry.data}
            {@const metaParts = [
              d.season ? `Season: ${d.season}` : '',
              d.format ? `Format: ${d.format}` : '',
              d.date ? `Snapshot: ${d.date}` : 'Current root snapshot',
              `Fetched: ${new SvelteDate(liveEntry.fetchedAt).toLocaleString()}`,
            ].filter(Boolean)}
            <div class="live-meta">{metaParts.join(' · ')}</div>
            {#if d.groups.length}
              {#each d.groups as group (group.category)}
                <section class="live-group">
                  <h4>{group.label}</h4>
                  {#each group.entries as entry, idx (`${entry.name}-${idx}`)}
                    <div class="live-row">
                      <span>{entry.name}</span>
                      <span>{entry.detail || '—'}</span>
                    </div>
                  {/each}
                </section>
              {/each}
            {:else}
              <div class="evidence-empty">
                No battles returned for this form.
              </div>
            {/if}
            <p class="evidence-caveat">
              Co-usage ≠ synergy or M-D legality.
            </p>
          {/if}
        </div>
        <p class="evidence-caveat">
          Battle data provided by
          <a href="https://championsbattledata.com/" target="_blank" rel="noopener noreferrer">
            Pokémon Champions Battle Data
          </a>. One Pokémon per lookup; no bulk mirroring. Check the season for M-D evidence.
        </p>
      </details>
      {/if}

      {#if row.patch}
        <p class="note"><strong>Patch:</strong> {row.patch}</p>
      {/if}
      {#each row.ec?.abilityForms ?? [] as form (form.name)}
        <p class="note">
          {form.ability} shares this slot and price
          {form.ladderRank && form.ladderTotal
            ? `· Champions ladder #${form.ladderRank} of ${form.ladderTotal.toLocaleString()}`
            : ''}
        </p>
      {/each}
      <p class="note">{row.note || 'No additional data note.'}</p>
    {/key}
  {/if}
</div>

<style>
  .role-save { white-space: normal; }
  .score-evidence-note { margin: .4rem 0; overflow-wrap: anywhere; font-size: var(--fs-sm); }
  .shortlist-status { margin: .3rem 0; color: var(--sel); overflow-wrap: anywhere; }

  .role-legend { margin: 4px 0 6px; }
  .scouting-role-groups { max-height: 18rem; overflow: auto; display: grid; gap: 5px; }
  .scouting-role-group > summary { cursor: pointer; }
  .scouting-role-group ul { list-style: none; padding: 0; margin: 4px 0; display: grid; gap: 3px; }
  .scouting-role-entry { border: 1px solid var(--line2); padding: 4px; overflow-wrap: anywhere; }
  .scouting-role-top { display: flex; align-items: baseline; justify-content: space-between; gap: 4px 8px; flex-wrap: wrap; }
  .role-peer-link { font-weight: bold; text-align: left; }
  .role-evidence { color: var(--muted); font-size: .9em; }
  .role-evidence.observed { color: var(--sel); }
  .source-evidence-row { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; padding-block: 2px; }
  .source-evidence-row > :last-child { text-align: right; }
  .detail-hero-text { min-width: 0; }
  .hero-item-row { display: flex; align-items: center; gap: 5px; margin-top: 3px; font-size: var(--fs-xs); }
  .inspector-primary-wrap { margin: 8px 0 6px; }
  .inspector-draft-cta { width: 100%; }
  .detail-sub {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .inspector-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin: 0 0 8px;
  }
  .abilities-row {
    margin-top: 6px;
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
  }
  .inspector-learnset { margin-block-start: var(--sp-3); min-inline-size: 0; }
  .inspector-learnset input { display: block; inline-size: 100%; margin-block-start: var(--sp-2); }
  .ev-threshold {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 6px;
  }
  .ev-threshold select {
    width: auto;
  }
  .meter-track {
    display: inline-block;
    width: 100%;
    min-width: 8ch;
    height: 8px;
    border: 1px solid var(--line2);
    background: var(--bg);
    overflow: hidden;
    vertical-align: middle;
  }
  .meter-fill {
    display: block;
    height: 100%;
    background: var(--good);
  }
  .wiki-stats {
    display: grid;
    gap: 2px;
    margin-top: 6px;
  }
  .wiki-stats .bar-row {
    grid-template-columns: 4ch minmax(8ch, 1fr) 5ch;
  }
  .link-btn {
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
  .link-btn:hover {
    color: var(--sel);
    text-decoration: underline;
  }
</style>
