<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { roleProfileOf, typesOf } from '../../shared/scoring.ts';
  import type { CompactRow } from '../../shared/types.ts';
  import { completionPrices, pickFitsCompletion, pricedDraftOption } from '../lib/draftWorkbench.ts';
  import { targetIds, targetOccupants } from '../lib/draftTargets.ts';
  import { roleMatches } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';
  import { roleEvidenceEntry, roleEvidenceShare } from '../lib/roleEvidenceDisplay.ts';
  import { defenseCoverage } from '../lib/typingCoverage.ts';
  import { normWiki, pokemonBaseStats } from '../lib/wiki.ts';
  import { teammateModes } from '../lib/teammateSuggestions.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import RoleCandidateActions from './RoleCandidateActions.svelte';

  interface Props { wide?: boolean; queue?: string; onInspect?: (id: string) => void; onNavigate?: () => void; }
  let { wide = false, queue = $bindable(''), onInspect, onNavigate }: Props = $props();
  let show = $state('all');
  let notice = $state('');
  let filter = $state<HTMLSelectElement>();
  const draft = $derived(store.draftState);
  const chains = $derived(draft.roleChains);
  const saved = $derived(targetIds(draft.watchlist, draft.interestPool, chains));
  const roles = $derived(Object.entries(chains).filter(([,ids]) => ids.length).sort(([a],[b])=>a.localeCompare(b)));
  const memberships = $derived.by(() => {
    const result = new SvelteMap<string,string[]>();
    for (const [role, ids] of roles) for (const id of ids) result.set(id, [...(result.get(id) ?? []),role]);
    return result;
  });
  const watching = $derived(saved.filter(id => !memberships.has(id)));
  let emptyState = $state<HTMLElement>();
  const watchKey = $derived.by(() => {
    let value = ':watchlist';
    while (Object.hasOwn(chains,value)) value += ':';
    return value;
  });
  const groups = $derived([
    ...roles.map(([role,ids]) => ({role,key:role,title:roleLabel(role),ids})),
    ...(watching.length ? [{role:'',key:watchKey,title:'Watchlist',ids:watching}] : []),
  ]);
  $effect(() => {
    if (queue && !groups.some(group => group.key === queue)) queue = '';
  });

  const owner = $derived(store.userCoach);
  const points = $derived(owner ? store.pointCap - store.spentFor(owner.id) : store.pointCap);
  const slots = $derived(Math.max(0, store.pickCount - store.userRoster.length));
  const mine = $derived(draft.mode === 'pre-draft' ? 'planning roster' : 'roster');
  const names = $derived(new Map(draft.coaches.map(coach => [coach.id, coach.name])));
  const occupants = $derived(targetOccupants(store.rosters, store.dataById, id => names.get(id) ?? id, owner?.id));
  const claimed = $derived(new Set([...occupants.bySpecies.keys(), ...(draft.mode === 'live' ? store.pickedSpecies : [])]));
  const prices = $derived(completionPrices(store.data, claimed));
  function roleEvidence(row: CompactRow, currentRole:string) {
    const entry = roleEvidenceEntry(roleProfileOf(row), currentRole);
    const evidence = entry?.evidence;
    const share = roleEvidenceShare(evidence);
    const namedRole = entry && normWiki(entry.role) !== normWiki(currentRole) ? roleLabel(entry.role) : '';
    const summary = evidence?.kind === 'submitted'
      ? share ? share.count + '/' + share.sample + ' submitted builds · ' + share.percent : 'Seen in submitted builds'
      : evidence?.kind === 'capability' ? 'Legal; no submitted evidence'
      : roleMatches(row,currentRole) ? 'Catalog or custom role' : 'Manually shortlisted';
    return {summary, namedRole, rare: share?.rare ?? false, tools:evidence?.reasons?.slice(0,4) ?? []};
  }

  function supportChecks(row:CompactRow,currentRole:string) {
    const profile = roleProfileOf(row);
    const demonstrated = (role:string) => profile.some(entry => entry.role === role && entry.evidence?.kind === 'submitted');
    const partners = teammateModes.flatMap(mode => {
      if (demonstrated(mode.payoff) && !demonstrated(mode.setter)) return [mode.setter];
      if (demonstrated(mode.setter) && !demonstrated(mode.payoff)) return [mode.payoff];
      return [];
    });
    if (roleEvidence(row,currentRole).tools.some(tool => /dragon energy|eruption|water spout/i.test(tool))) {
      partners.unshift('Speed control and HP preservation');
    }
    const weak = (defenseCoverage(typesOf(row)) ?? []).filter(group => group.multiplier > 1).flatMap(group => group.types);
    return {partners:partners.slice(0,3),weak:weak.slice(0,5)};
  }

  function rowState(row:CompactRow|undefined) {
    if (!row) return {label:'Not in catalog',detail:'Kept for reference.',available:false};
    const occupied = occupants.byForm.get(row.id) ?? occupants.bySpecies.get(row.s);
    if (occupied) {
      if (occupied.card.id === row.id) return {
        label:occupied.mine ? 'On your ' + mine : 'Taken by ' + occupied.owner, detail:'', available:false,
      };
      return {label:'Species already reserved',detail:occupied.card.n + (occupied.mine ? ' is on your ' + mine : ' was taken by ' + occupied.owner) + '.',available:false};
    }
    const issue = draft.mode === 'pre-draft' ? store.validatePlanAdd(row) : store.validatePick(row,draft.userIndex);
    if (issue) return {
      label:row.c != null && row.c > points && issue.includes('cap') ? 'Over budget' : 'Unavailable',detail:issue,available:false,
    };
    return {label:'Available',detail:(points-row.c!) + ' points left after pick',available:true,
      reserveWarning:pricedDraftOption(row) && !pickFitsCompletion(row,prices,slots,points)};
  }

  const entries = $derived(new Map(saved.map(id => {
    const row = store.dataById.get(id);
    return [id, {id, row, status:rowState(row)}] as const;
  })));
  const visibleGroups = $derived(groups.filter(group => !queue || group.key === queue).map(group => {
    const ranked = group.ids.map((id, i) => ({...entries.get(id)!,rank:i+1}));
    const first = ranked.find(entry => entry.status.available && !entry.status.reserveWarning)?.id;
    return {...group, first, ranked:show === 'available' ? ranked.filter(entry => entry.status.available) : ranked};
  }));
  async function move(role:string,id:string,to:string,name:string,button:HTMLButtonElement) {
    const wasFocused = document.activeElement === button;
    const actions = button.parentElement;
    store.reorderChain(role,id,to);
    notice = name + ' is now priority ' + (chains[role].indexOf(id)+1) + ' in ' + roleLabel(role) + '.';
    await tick();
    if (wasFocused && button.disabled) actions?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
  }
  const announce = (message:string) => { notice = message; };
  const focusFilter = () => (filter?.isConnected ? filter : emptyState)?.focus({preventScroll:true});
</script>

<div class="targets" class:wide class:overview={!queue}>
  <header class="scout-head">
    <div>
      <h3>Role shortlists</h3>
      <p class="muted">Rank by role. #1 is your first pick.</p>
    </div>
    <div class="queue-summary"><strong>{saved.length}</strong> {saved.length === 1 ? 'candidate' : 'candidates'} <span aria-hidden="true">/</span> <strong>{roles.length}</strong> {roles.length === 1 ? 'role' : 'roles'}</div>
  </header>

  {#if saved.length}
    <div class="controls">
      <label>Role list
        <select aria-label="Shortlist" bind:this={filter} value={queue} onchange={event => {
          const next = event.currentTarget.value;
          if (next === queue) return;
          onNavigate?.();
          queue = next;
        }}>
          <option value="">All saved candidates</option>
          {#each groups as group (group.key)}<option value={group.key}>{group.title} ({group.ids.length})</option>{/each}
        </select>
      </label>
      <label>Availability
        <select bind:value={show}><option value="all">All statuses</option><option value="available">Available only</option></select>
      </label>
    </div>
  {/if}
  {#if saved.length && show === 'available'}<p class="muted">Show all statuses to reorder.</p>{/if}
  <p class="sr-notice" role="status">{notice}</p>

  {#each visibleGroups as group (group.key)}
    <section class="role-section" aria-label={group.title + ' candidates'}>
      <header class="role-heading">
        <h4>{group.title}</h4><span>{group.ids.length} {group.ids.length === 1 ? 'candidate' : 'candidates'}</span>
      </header>
      {#if !group.role}<p class="watch-help">No role. Use <strong>Edit roles</strong> to rank it.</p>{/if}
      {#if group.ranked.length}
        <ol class="target-list" aria-label={group.role ? group.title + ' priorities' : 'Watched candidates'}>
          {#each group.ranked as { id, row, status, rank }, i (id)}
            {@const name = row?.n ?? id}
            <li class="candidate" data-candidate={id}>
              <div class="candidate-body">
                {#if group.role}
                  <div class="priority">
                    <span class="rank" aria-label={'Priority ' + rank}><small>#</small>{rank}</span>
                    {#if show === 'all'}<div class="order-controls" role="group" aria-label={'Priority for ' + name}>
                      <button type="button" class="btn small move" disabled={i === 0} title="Move up one place"
                        aria-label={'Move ' + name + ' up'} onclick={event => move(group.role,id,group.ranked[i-1].id,name,event.currentTarget)}>↑</button>
                      <button type="button" class="btn small move" disabled={i === group.ranked.length - 1} title="Move down one place"
                        aria-label={'Move ' + name + ' down'} onclick={event => move(group.role,id,group.ranked[i+1].id,name,event.currentTarget)}>↓</button>
                    </div>{/if}
                  </div>
                {/if}
                <div class="identity">
                  {#if row}<SpriteIcon {row} />{/if}
                  <div class="identity-text">
                    <div class="name-price">
                      {#if row}<button class="target-name" type="button" title={'Inspect ' + name + ' on the Draft Board'} onclick={() => onInspect ? onInspect(id) : store.selectMon(id)}>{name}</button>
                      {:else}<strong>{name}</strong>{/if}
                      <span class="cost">{row?.c == null ? 'Unpriced' : row.c + 'p'}</span>
                    </div>
                    {#if row}<div class="type-chips">{#each typesOf(row) as type (type)}<TypeChip typeName={type} />{/each}</div>{/if}
                  </div>
                </div>
                <div class="role-note">
                  {#if group.role && row}
                    {@const ev = roleEvidence(row,group.role)}
                    <span>{ev.summary}{ev.rare ? ' · Rare in sample' : ''}</span>
                    {#if ev.namedRole}<small>Evidence: {ev.namedRole}</small>{/if}
                    {#if ev.tools.length}<small>{ev.tools.join(' · ')}</small>{/if}
                  {:else if draft.interestPool[id]}<span>Interest: {draft.interestPool[id]}</span>{/if}
                </div>
                <div class="availability" class:first={group.role && group.first === id}>
                  <strong>{group.role && group.first === id ? 'First available' : status.label}</strong>
                  {#if status.detail}<small>{status.detail}</small>{/if}
                  {#if status.reserveWarning}<small class="reserve-warning">Too few points or species to finish.</small>{/if}
                </div>
              </div>
              {#if group.role && row && queue === group.key}
                {@const stats = pokemonBaseStats(store.wikiDex, row.id, row)}
                {@const support = supportChecks(row,group.role)}
                <details class="more-facts">
                  <summary>Stats &amp; support</summary>
                  {#if stats}<p>Speed {stats[5]} · Atk {stats[1]} · SpA {stats[3]}</p>{/if}
                  {#if support.partners.length}<p>Partners: {support.partners.join(' / ')}</p>{/if}
                  {#if support.weak.length}<div class="type-chips">Switch-ins for {#each support.weak as type (type)}<TypeChip typeName={type} />{/each}</div>{/if}
                </details>
              {/if}
              <RoleCandidateActions {id} {name} roles={memberships.get(id) ?? []}
                profile={row ? roleProfileOf(row) : []} onchange={announce} onlostfocus={focusFilter} />
            </li>
          {/each}
        </ol>
      {:else}<p class="empty">No available candidates.</p>{/if}
    </section>
  {:else}
    {#if !saved.length}
      <div class="empty-board" tabindex="-1" bind:this={emptyState}>
        <strong>No saved candidates yet.</strong>
        <p>Save a Board pick to a role.</p>
      </div>
    {/if}
  {/each}
</div>

<style>
  .targets { min-width:0; overflow-wrap:anywhere; }
  .targets.wide { max-width:96rem; margin-inline:auto; }
  .scout-head, .role-heading, .controls, .queue-summary, .type-chips, .name-price, .order-controls { display:flex; align-items:center; flex-wrap:wrap; }
  .scout-head { justify-content:space-between; gap:.7rem; border-bottom:1px solid var(--line2); padding-bottom:.65rem; }
  .scout-head h3, .role-heading h4 { margin:0; color:var(--text); }
  .scout-head p, .empty-board p { margin:.25em 0 0; }
  .queue-summary { gap:.35em; color:var(--muted); }
  .queue-summary strong, .rank { color:var(--accent); }
  .controls { gap:.55rem 1rem; padding:.75rem 0 .35rem; }
  .controls label { display:grid; gap:.2rem; color:var(--muted); min-width:0; max-width:100%; }
  .controls select { min-width:0; max-width:100%; }
  .role-section { margin-top:1rem; min-width:0; }
  .role-heading { gap:.55rem; padding:.4rem .65rem; border-inline-start:3px solid var(--accent); background:var(--table-head); }
  .role-heading span, .watch-help { color:var(--muted); }
  .overview .role-section + .role-section { margin-top:1.65rem; }
  .overview .role-heading {
    justify-content:space-between;
    gap:.25rem 1rem;
    padding:.65rem .8rem;
    border-inline-start-width:4px;
    background:var(--panel2);
    background:color-mix(in srgb, var(--panel2), var(--accent) 11%);
  }
  .overview .role-heading h4 { min-width:0; font-size:1.25em; font-weight:800; line-height:1.2; }
  .overview .role-heading span { font-size:.875em; font-variant-numeric:tabular-nums; }
  .watch-help { margin:.6rem .25rem; }
  .target-list { display:grid; gap:.45rem; list-style:none; margin:.45rem 0 0; padding:0; }
  .candidate { display:flex; flex-direction:column; min-width:0; border:1px solid var(--line2); background:var(--panel); }
  .candidate-body { display:grid; grid-template-columns:auto minmax(12rem,1.25fr) minmax(8rem,1fr) minmax(9rem,.9fr); align-items:center; gap:.45rem .9rem; padding:.5rem .7rem; }
  .candidate-body:not(:has(.priority)) { grid-template-columns:minmax(12rem,1.25fr) minmax(8rem,1fr) minmax(9rem,.9fr); }
  .priority { display:flex; align-items:center; gap:.55rem; }
  .rank { font-size:1.16em; min-width:2ch; font-weight:bold; font-variant-numeric:tabular-nums; }
  .rank small { color:var(--muted); font-size:.7em; }
  .order-controls { gap:.15rem; flex-wrap:nowrap; }
  .order-controls .move { min-width:28px; min-height:28px; padding:.1em; font-size:1.02em; }
  .identity { min-width:0; display:flex; align-items:center; gap:.55rem; }
  .identity :global(.mon-sprite) { flex:none; }
  .identity-text, .role-note, .availability { min-width:0; }
  .name-price { gap:.25rem .45rem; }
  .target-name { text-align:left; color:var(--text); font:inherit; font-weight:bold; border:0; background:none; cursor:pointer; min-height:26px; padding:0; overflow-wrap:anywhere; max-width:100%; }
  .target-name:hover { text-decoration:underline; color:var(--sel); }
  .cost { color:var(--cost); white-space:nowrap; }
  .type-chips { gap:.2rem; }
  .availability strong, .role-note span, .role-note small, .availability small { display:block; }
  .availability small, .role-note small, .more-facts { color:var(--muted); }
  .availability.first strong { color:var(--accent); }
  .availability .reserve-warning { color:var(--warn); }
  .more-facts { padding:0 .7rem .35rem; }
  .more-facts summary { cursor:pointer; width:fit-content; padding:.2rem 0; }
  .more-facts p { margin:.25rem 0; }
  .empty-board { margin:1rem 0; padding:1rem; border:1px dashed var(--line2); }
  .sr-notice { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  @media (max-width:900px) {
    .candidate-body, .candidate-body:not(:has(.priority)) { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
    .priority { grid-column:1; grid-row:1; }
    .availability { grid-column:2; grid-row:1; justify-self:end; text-align:right; max-width:100%; }
    .candidate-body:not(:has(.priority)) .availability { grid-column:auto; grid-row:auto; }
  }
  @media (max-width:520px) {
    .candidate-body, .candidate-body:not(:has(.priority)) { grid-template-columns:minmax(0,1fr); gap:.4rem; }
    .priority { grid-column:auto; }
    .availability { grid-column:auto; grid-row:auto; justify-self:start; text-align:left; }
    .role-note:empty { display:none; }
  }
</style>
