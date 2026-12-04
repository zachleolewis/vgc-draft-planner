<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import type { CompactRow, RoleProfileEntry } from '../../shared/types.ts';
  import { legal, mdPending, roleProfileOf, rolesOf, typesOf } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';
  import { normWiki, pokemonBaseStats, wikiPokemon } from '../lib/wiki.ts';
  import { championsLearnset } from '../lib/typingCoverage.ts';
  import TypeChip from './TypeChip.svelte';

  import { getPreviewEvidence, previewRoles } from '../lib/rolePreview.ts';
  import RoleScope from './RoleScope.svelte';
  import { collectRoleGroups, scopedRoles } from '../lib/roleScope.ts';

  let roleGroupFilter = $state('');
  let roleQuery = $state('');
  const roleGroups = $derived(collectRoleGroups(store.bigBoardRoles));
  const visibleRoles = $derived(scopedRoles(roleGroups, roleGroupFilter, roleQuery));

  interface Props {
    rows?: CompactRow[];
  }

  let { rows }: Props = $props();

  function fmt(v: number | null | undefined): string {
    return v == null || !Number.isFinite(v) ? '—' : v.toFixed(1);
  }

  function observedProfile(profile?: RoleProfileEntry): string {
    if (!profile) return 'Tagged for this role';
    if (profile.evidence?.kind === 'submitted') return (profile.evidence.count ?? 0) + '/' + (profile.evidence.sample ?? 0) + ' submitted builds';
    if (profile.via === 'Submitted builds' || profile.via === 'Possible tools') return profile.via;
    if (profile.via === 'override') return 'Curated assignment';
    if (profile.via === 'fallback') return 'Curated fallback';
    if (profile.via === 'tag') return 'Tagged for this role';
    if (!['move/ability', 'item', 'spread', 'stat+move'].includes(profile.via)) return profile.via;
    const method = profile.via === 'stat+move' ? 'stat + move' : profile.via;
    return profile.pct > 0
      ? `${profile.tier === 'primary' ? 'Primary' : 'Secondary'} · ${profile.pct}% role evidence (${method})`
      : `${profile.tier === 'primary' ? 'Primary' : 'Secondary'} · ${method}`;
  }

  const boardRows = $derived(rows ?? store.sortedFilteredRows);
  const scoutRules = $derived(store.configMeta?.roleRules?.rules as Record<string, string[]> | undefined);
  const itemRules = $derived(store.configMeta?.roleRules?.itemRules as Record<string, string[]> | undefined);
  const rosterRoles = $derived(new Set(store.userRoster.flatMap(id => rolesOf(store.dataById.get(id)))));
  const budgetLeft = $derived(store.pointCap - store.spentFor(store.userCoach?.id || '__you__'));

  function candidateStatus(row: CompactRow): string {
    if (mdPending(row)) return 'Price pending';
    if (!legal(row)) return 'Not eligible';
    const isPlan = store.draftState.mode === 'pre-draft';
    if ((isPlan ? store.planIds : store.pickedIds).has(row.id)) return isPlan ? 'Planned' : 'Taken';
    if ((isPlan ? store.planSpecies : store.pickedSpecies).has(row.s)) return 'Species taken';
    if (row.c == null || row.c <= 0) return 'Unpriced';
    return row.c > budgetLeft ? 'Over budget' : 'Available';
  }

  const previewByName = new Map(previewRoles.map(rule => [rule.label, rule]));

  function roleTools(row: CompactRow, role: string, profile?: RoleProfileEntry): Array<{ name: string; observed: boolean }> {
    const preview = previewByName.get(role);
    if (preview && (profile?.via === 'Submitted builds' || profile?.via === 'Possible tools')) {
      const e = getPreviewEvidence(row, preview, store.wikiDex);
      return [...new Set([...e.reasons, ...e.possible])].slice(0, 3)
        .map(name => ({ name, observed: e.reasons.includes(name) }));
    }
    const clues = scoutRules?.[role] ?? (role === 'Trick Room' ? ['Trick Room'] : []);
    const itemClues = itemRules?.[role] ?? [];
    if (!clues.length && !itemClues.length) return [];
    const p = wikiPokemon(store.wikiDex, row.id);
    const observed = new Set(store.draftState.lens === 'tournament' ? [] : [
      ...(row.mv ?? []).map(x => normWiki(x.name)),
      ...(row.ab ?? []).map(x => normWiki(x.name)),
      ...(row.ec?.abilityForms ?? []).map(x => normWiki(x.ability)),
    ]);
    const dex = new Set([...(championsLearnset(row) ?? []), ...(p?.ab ?? [])].map(normWiki));
    const items = new Set((store.draftState.lens === 'tournament' ? [] : row.it ?? []).map(x => normWiki(x.name)));
    return [
      ...clues.filter(n => observed.has(normWiki(n))).map(name => ({ name, observed: true })),
      ...itemClues.filter(n => items.has(normWiki(n))).map(name => ({ name, observed: true })),
      ...clues.filter(n => !observed.has(normWiki(n)) && dex.has(normWiki(n))).map(name => ({ name, observed: false })),
    ].slice(0, 3);
  }

  const roleBuckets = $derived.by(() => {
    if (!store.uiPrefs.bigBoard) return [];
    const byRole = new Map<string, Array<{ row: CompactRow; profile?: RoleProfileEntry }>>(
      visibleRoles.map(role => [role, []])
    );
    for (const row of boardRows) {
      const profile = new Map(roleProfileOf(row).map(p => [p.role, p]));
      for (const role of new Set(rolesOf(row))) {
        byRole.get(role)?.push({ row, profile: profile.get(role) });
      }
    }
    return [...byRole].map(([role, items]) => ({ role, items }));
  });

  function selectFromRow(event: MouseEvent, id: string) {
    if (event.target instanceof Element && event.target.closest('button,a,input,select,textarea,[role="button"]')) return;
    void store.selectMon(id);
  }
</script>

<div id="bigBoard" class="big-board" class:hidden={!store.uiPrefs.bigBoard}>
  {#if store.uiPrefs.bigBoard}
    <p class="board-guide muted">Uses Board filters and sort. Select a row to inspect. “Dex” shows a possible move or ability, not a submitted set.</p>
    <RoleScope roles={store.bigBoardRoles} groups={roleGroups} bind:group={roleGroupFilter} bind:query={roleQuery} />
    {#if !roleBuckets.length}<p class="muted empty">No roles match your search.</p>{/if}
    {#each roleBuckets as bucket, index (bucket.role)}
      {@const labelId = `big-board-role-${index}`}
      <section class="big-board-role" aria-labelledby={labelId}>
        <h4 id={labelId}>
          {roleLabel(bucket.role)}
          <span class="muted role-count">{bucket.items.length} {bucket.items.length === 1 ? 'candidate' : 'candidates'}</span>
          {#if store.draftState.roleNeeds[bucket.role] && !rosterRoles.has(bucket.role)}
            <span class="tag warn gap-tag">Roster gap</span>
          {/if}
        </h4>
        {#if bucket.items.length}
          <!-- Keyboard users must be able to scroll each candidate table. -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <div class="role-scroll" role="region" aria-label={`${roleLabel(bucket.role)} candidates`} tabindex="0">
            <table aria-labelledby={labelId}>
              <thead>
                <tr>
                  <th scope="col">Pokémon / type</th>
                  <th scope="col">Cost / status</th>
                  <th scope="col">Score</th>
                  <th scope="col">Base Spe</th>
                  <th scope="col">Why it fits</th>
                  <th scope="col">Other roles</th>
                </tr>
              </thead>
              <tbody>
                {#each bucket.items as { row, profile }, i (row.id)}
                  {@const ownScore = store.scoreFor(row.id, 'balanced')}
                  {@const baseScore = store.scoreFor(row.id, 'baseBalanced')}
                  {@const diff = ownScore != null && baseScore != null ? ownScore - baseScore : null}
                  {@const stats = pokemonBaseStats(store.wikiDex, row.id, row)}
                  {@const tools = roleTools(row, bucket.role, profile)}
                  {@const other = rolesOf(row).filter(role => role !== bucket.role)}
                  <!-- The name button supplies equivalent keyboard access without overriding table roles. -->
                  <tr class:current={store.draftState.selectedId === row.id}
                    onclick={(e) => selectFromRow(e, row.id)}>
                    <th scope="row">
                      <div class="name-line">
                        <span class="muted rank" aria-label={`Position ${i + 1}`}>{i + 1}.</span>
                        <button
                          type="button"
                          class="btn small link-inline"
                          data-select={row.id}
                          aria-current={store.draftState.selectedId === row.id ? 'true' : undefined}
                          onclick={() => store.selectMon(row.id)}
                        >{row.n}</button>
                      </div>
                      <div class="labels">
                        {#each typesOf(row) as type (type)}
                          <TypeChip typeName={type} />
                        {/each}
                      </div>
                    </th>
                    <td>
                      <span class="metric">{row.c == null ? '—' : `${row.c}p`}</span>
                      <small class="muted">{candidateStatus(row)}</small>
                    </td>
                    <td>
                      <span class="metric">{fmt(ownScore)}</span>
                      {#if diff != null && Math.abs(diff) >= 0.05}
                        <small class:gain={diff > 0}>{diff > 0 ? '+' : ''}{diff.toFixed(1)} vs base</small>
                      {/if}
                    </td>
                    <td class="metric">{stats?.[5] ?? '—'}</td>
                    <td>
                      <div class="labels">
                        {#each tools as tool (tool.name)}<span class="tag">{tool.name}{tool.observed ? '' : ' · Dex'}</span>{/each}
                        {#if stats && bucket.role === 'Physical Attacker'}<span class="tag">Atk {stats[1]}</span>{/if}
                        {#if stats && bucket.role === 'Special Attacker'}<span class="tag">SpA {stats[3]}</span>{/if}
                      </div>
                      <small class="muted">{observedProfile(profile)}</small>
                    </td>
                    <td>
                      <div class="labels">
                        {#each other.slice(0, 3) as role (role)}<span class="tag">{roleLabel(role)}</span>{/each}
                        {#if other.length > 3}<span class="muted" title={other.slice(3).join(', ')}>+{other.length - 3}</span>{/if}
                        {#if !other.length}<span class="muted">—</span>{/if}
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="muted empty">No candidates match these filters.</p>
        {/if}
      </section>
    {/each}
  {/if}
</div>

<style>
  .big-board,
  .big-board-role {
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
  }
  .board-guide,
  .empty {
    margin: 0;
  }
  h4 {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem;
    overflow-wrap: anywhere;
  }
  .role-count,
  .gap-tag {
    text-transform: none;
    font-weight: normal;
  }
  .role-scroll {
    min-width: 0;
    max-height: 22rem;
    overflow: auto;
    scroll-padding-top: 2.5rem;
    border: 1px solid var(--line);
  }
  .role-scroll:focus-visible {
    outline: 2px solid var(--sel);
    outline-offset: 2px;
  }
  table {
    border-spacing: 0;
    width: 100%;
    min-width: 34rem;
    font-size: var(--fs-sm);
    text-align: left;
  }
  th,
  td {
    border-bottom: 1px solid var(--line);
    padding: 0.38rem 0.42rem;
    vertical-align: top;
  }
  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--table-head);
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:is(:hover, :focus-within, .current) {
    background: var(--table-active);
  }
  tbody tr.current th[scope='row'] {
    box-shadow: inset 3px 0 0 var(--sel);
  }
  .name-line,
  .labels {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0.2rem 0.3rem;
  }
  .name-line {
    flex-wrap: nowrap;
    margin-bottom: 0.2rem;
  }
  .labels :global(.tag) {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .rank,
  .metric {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .gain {
    color: var(--sel);
  }
  small {
    display: block;
    font-size: 0.9em;
    margin-top: 0.15rem;
  }
  .link-inline {
    border: 0;
    background: transparent;
    padding: 0;
    font: inherit;
    font-weight: 700;
    text-align: left;
    overflow-wrap: anywhere;
  }
</style>
