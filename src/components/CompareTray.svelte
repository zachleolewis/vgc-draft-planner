<script module lang="ts">
  export type CompareView = 'stats' | 'roles' | 'types' | 'draft' | 'evidence';
</script>

<script lang="ts">
  import { publicProfile } from '../lib/profile.ts';
  import { roleLabel } from '../lib/roleLabel.ts';
  import type { DraftLens } from '../../shared/types.ts';
  import { tick } from 'svelte';
  import type { CompactRow } from '../../shared/types.ts';
  import { typesOf, sourceMetrics, roleProfileOf } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';
  import { completionPrices, pointsToFill } from '../lib/draftWorkbench.ts';
  import { roleMatches } from '../lib/rolePreview.ts';
  import { roleAlternatives } from '../lib/roleAliases.ts';
  import { normWiki, wikiAbilityNames } from '../lib/wiki.ts';
  import { buildAttackCoverage, championsLearnset, defenseCoverage, defensiveAbilityNotes } from '../lib/typingCoverage.ts';
  import { statNames, statMax, statProfile, relative, roleSupport, roleGroups } from '../lib/comparisonProfile.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import DraftFlowPickSearch from './DraftFlowPickSearch.svelte';

  let { onInspect, onNavigate, viewId = $bindable('stats') }: {
    onInspect?: (id: string) => void;
    onNavigate?: () => void;
    viewId?: CompareView;
  } = $props();
  type Cell = { label: string; detail?: string; value?: number | null; bar?: boolean; tags?: string[] };
  type Metric = { label: string; displayLabel?: string; cells: Cell[] };
  type Section = { title: string; metrics: Metric[] };
  const views = [
    { id: 'stats', label: 'Base stats', title: 'Battle stats', note: 'Base stats only. Trick Room reverses Speed within a priority bracket.' },
    { id: 'roles', label: 'Roles & tools', title: 'What can each pick do?', note: 'Shared roles show overlap. Other roles separate picks. Roles may come from different builds.' },
    { id: 'types', label: 'Type coverage', title: 'What matchups change?', note: 'Defense: typing only. Offense: full learnset vs single types, not one set.' },
    { id: 'draft', label: 'Draft cost', title: 'Does this pick fit the budget?', note: 'Each pick is tested against the same roster. The floor is the cheapest distinct-species finish, not a recommended team.' },
    { id: 'evidence', label: 'Evidence', title: 'What do the sources show?', note: 'Separate tournament and ranked samples. Not win forecasts.' },
  ] as const;
  let desk = $state<HTMLDivElement>();
  async function unpin(row: CompactRow) {
    const index = rows.findIndex(r => r.id === row.id);
    store.toggleCompare(row.id);
    await tick();
    const next = desk?.querySelectorAll<HTMLButtonElement>('[data-compare-del]');
    (next?.[Math.min(index, next.length - 1)] ?? desk?.querySelector<HTMLInputElement>('input[role="combobox"]'))?.focus();
  }
  function keepCandidateFocusVisible(event: FocusEvent) {
    const target = event.target;
    const region = event.currentTarget;
    if (!(target instanceof HTMLButtonElement) || !(region instanceof HTMLElement) ||
      !target.closest('[data-candidate]')) return;

    // Correct the browser's Tab scroll after it runs; it does not account for sticky overlays.
    requestAnimationFrame(() => {
      if (document.activeElement !== target || !region.contains(target)) return;
      const gap = 4;
      const pane = region.getBoundingClientRect();
      const axis = region.querySelector('.axis-head')?.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const left = Math.max(pane.left, axis?.right ?? pane.left) + gap;
      const right = pane.left + region.clientWidth - gap;
      if (rect.left < left) region.scrollLeft += rect.left - left;
      else if (rect.right > right) region.scrollLeft += rect.right - right;

      const navigation = document.getElementById('workspace-navigation');
      const header = navigation?.closest('.topbar')?.getBoundingClientRect();
      const band = navigation?.closest('.planner-navigation')?.getBoundingClientRect();
      const top = Math.max(0, header?.bottom ?? 0, band?.bottom ?? 0) + gap;
      const bottom = document.documentElement.clientHeight - gap;
      if (rect.top < top) window.scrollBy({ top: rect.top - top, behavior: 'instant' });
      else if (rect.bottom > bottom) window.scrollBy({ top: rect.bottom - bottom, behavior: 'instant' });
    });
  }

  let requestedRef = $state('');
  const view = $derived(views.find(v => v.id === viewId) ?? views[0]);
  const absent = 'Not available';
  const points = (n: number | null | undefined) => n == null ? absent : n + ' pts';
  const pct = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? absent : n.toFixed(1) + '%';
  const rows = $derived(store.draftState.compareIds.map(id => store.dataById.get(id)).filter((r): r is CompactRow => Boolean(r)));
  const ids = $derived(new Set(rows.map(row => row.id)));
  const ref = $derived(rows.find(row => row.id === requestedRef) ?? rows[0]);
  const refIndex = $derived(rows.findIndex(row => row.id === ref?.id));
  const roster = $derived(store.userRoster.map(id => store.dataById.get(id)).filter((r): r is CompactRow => Boolean(r)));
  const picked = $derived(new Set(roster.map(row => row.id)));
  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const left = $derived(store.pointCap - (store.userCoach ? store.spentFor(store.userCoach.id) : 0));
  const slotsLeft = $derived(Math.max(0, store.pickCount - store.userRoster.length));
  const live = $derived(store.draftState.mode === 'live');
  const prices = $derived(completionPrices(store.data, new Set([
    ...roster.map(row => row.s), ...(live ? store.draftState.picks.map(pick => pick.species) : []),
    ...[...store.allRosteredIds].flatMap(id => { const r = store.dataById.get(id); return r ? [r.s] : []; }),
  ])));
  const missing = $derived(Object.keys(store.draftState.roleNeeds ?? {}).filter(name =>
    store.draftState.roleNeeds[name] && !roster.some(row => roleMatches(row,name))));

  function prospect(row: CompactRow): Cell {
    if (picked.has(row.id)) return { label: 'On your roster' };
    const error = live ? store.validatePick(row,store.draftState.userIndex) : store.validatePlanAdd(row);
    return error ? { label: 'Cannot add', detail: error } : { label: 'Can add individually' };
  }
  function afterPick(row: CompactRow): Cell {
    if (budgetStatus === 'unknown') return { label: 'Budget unavailable', detail: 'Past pick price unknown' };
    const estimate = budgetStatus === 'estimated' ? '≈' : '';
    if (picked.has(row.id)) return { label: estimate + points(left), detail: 'Already accounted for' };
    if (prospect(row).label === 'Cannot add' || row.c == null) return { label: 'Not applicable' };
    const balance = left - row.c, slots = slotsLeft - 1;
    const floor = pointsToFill(prices, slots, row.s);
    return { label: estimate + points(balance), detail: slots <= 0 ? 'No slots left'
      : floor == null ? 'Too few unique species left'
      : floor > balance ? (floor - balance) + 'p short of a full roster' : floor + 'p minimum to finish' };
  }

  const profiles = $derived(rows.map(row => statProfile(store.wikiDex,row)));
  const roles = $derived(roleGroups(rows));
  const abilities = $derived(rows.map(row => wikiAbilityNames(store.wikiDex,row)));
  // Curated high-impact doubles utility. These are legal-pool capabilities, not usage or a single set.
  const toolGroups = [
    ['Turn order', ['Tailwind','Trick Room','Icy Wind','Electroweb','Thunder Wave','After You','Quash']],
    ['Protection & redirection', ['Wide Guard','Quick Guard','Mat Block','Crafty Shield','Follow Me','Rage Powder','Ally Switch']],
    ['Disruption', ['Fake Out','Taunt','Encore','Disable','Spore','Haze','Clear Smog','Snarl','Parting Shot']],
    ['Team support', ['Helping Hand','Coaching','Heal Pulse','Life Dew','Reflect','Light Screen','Aurora Veil']],
  ] as const;
  const learned = $derived(rows.map(row => { const pool = championsLearnset(row); return pool ? new Set(pool) : undefined; }));
  const defenses = $derived(rows.map(row => defenseCoverage(typesOf(row))));
  const offenses = $derived(rows.map(row => buildAttackCoverage(row)));
  const sources = $derived(rows.map(row => sourceMetrics(row, store.evidenceLens, store.tournamentLenses, store.configMeta?.leagueRules?.regulation)));
  const sourceNames = $derived(store.evidenceLens === 'combined' ? ['Tournament', 'Ranked'] : store.evidenceLens === 'smogon' ? ['Ranked'] : ['Tournament']);
  const read = (label: string, fn: (row: CompactRow, index: number) => Cell): Metric => ({ label, cells: rows.map(fn) });
  const readRole = (name: string, fn: (row: CompactRow, index: number) => Cell): Metric => ({ ...read(name, fn), displayLabel: roleLabel(name) });
  const numeric = (label: string, fn: (i: number) => number | null, bar = false): Metric => read(label, (_,i) => {
    const value = fn(i); return { label: value == null ? absent : String(value), value, bar };
  });
  const typed = (tags: string[] | undefined): Cell => ({ label: tags?.length ? tags.join(', ') : tags ? 'None' : absent, tags });
  const roleRows = (names: string[]): Metric[] => names.map(name => readRole(name, (_,i) => roleSupport(roles.roles[i].get(name))));

  const sections: Section[] = $derived.by(() => {
    if (viewId === 'stats') return [
      { title: 'Base values', metrics: statNames.map((name,k) => numeric(name,i => profiles[i].values[k],true)) },
      { title: 'Stat total', metrics: [numeric('Base stat total', i => profiles[i].total)] },
    ];
    if (viewId === 'roles') return [
      { title: 'Available tools', metrics: [read('Ability options', (_,i) => ({ label: abilities[i].join(', ') || absent }))] },
      { title: 'Possible doubles moves', metrics: toolGroups.map(([name, moves]) => read(name,(_,i) => ({
        label: learned[i] ? moves.filter(m => learned[i]?.has(normWiki(m))).join(', ') || 'None of these tools' : absent,
      }))) },
      { title: 'Unfilled roster goals', metrics: missing.map(name => readRole(name,row => {
        const aliases = roleAlternatives(name).map(a => a.toLowerCase());
        const entry = roleProfileOf(row).find(e => aliases.includes(e.role.toLowerCase()));
        return entry ? roleSupport(entry) : { label: roleMatches(row,name) ? 'Plan rule' : 'Not tagged' };
      })) },
      { title: 'Distinguishing roles', metrics: roleRows(roles.other) },
      { title: rows.length === 1 ? 'Catalog roles' : 'Shared roles', metrics: roleRows(roles.shared) },
    ];
    if (viewId === 'types') return [
      { title: 'Defensive typing', metrics: [
        read('Typing', row => typed(typesOf(row).length ? typesOf(row) : undefined)),
        ...([[4,'4× weakness'],[2,'2× weakness'],[0,'Immunity'],[0.5,'½× resistance'],[0.25,'¼× resistance']] as const)
          .map(([m,label]) => read(label,(_,i) => typed(defenses[i] ? defenses[i]?.find(g => g.multiplier === m)?.types ?? [] : undefined))),
        read('Ability exceptions', (_,i) => {
          const notes = defensiveAbilityNotes(abilities[i]);
          return { label: !abilities[i].length ? absent : notes.map(n => n.name + ': ' + n.note).join(' ') || 'None catalogued' };
        }),
      ] },
      { title: 'Super-effective targets', metrics: [
        read('Same-type attacks', (_,i) => typed(offenses[i]?.rows.filter(r => r.stab.length).map(r => r.target))),
        read('Off-type attacks only', (_,i) => typed(offenses[i]?.rows.filter(r => !r.stab.length && r.other.length).map(r => r.target))),
      ] },
    ];
    if (viewId === 'draft') return [
      { title: 'Price and eligibility', metrics: [
        read('Draft cost', row => ({ label: points(row.c), value: row.c })),
        read('Roster availability', prospect),
      ] },
      { title: 'One-pick scenario', metrics: [read('Points after adding', afterPick)] },
      { title: 'Board model', metrics: [read('Balanced score', row => ({ label: store.scoreFor(row.id)?.toFixed(1) ?? absent }))] },
    ];
    return sourceNames.map(source => {
      const entry = (i: number) => sources[i].find(e => e.source === source);
      return { title: source + ' evidence', metrics: [
        read('Source', (_,i) => ({ label: entry(i)?.label ?? absent })),
        read('Usage', (_,i) => ({ label: pct(entry(i)?.u) })),
        read('Win rate', (_,i) => ({ label: pct(entry(i)?.w) })),
        read('Win-rate sample', (_,i) => {
          const n = entry(i)?.ws; return { label: n != null && n > 0 ? n.toLocaleString() + (source === 'Tournament' ? ' sets' : ' battles') : absent };
        }),
        read('Provenance', (_,i) => ({ label: entry(i)?.evidenceStatus ?? absent, detail: entry(i)?.evidenceNote })),
      ] };
    });
  });
  const onlyDiff = $derived(rows.length > 1 && store.compareDiffOnly);
  const visible = $derived(sections.map(s => ({ ...s, metrics: s.metrics.filter(m => !onlyDiff ||
    new Set(m.cells.map(c => c.label + '\n' + (c.detail ?? ''))).size > 1) })).filter(s => s.metrics.length));
  const hiddenCount = $derived(sections.reduce((n,s) => n+s.metrics.length,0) - visible.reduce((n,s) => n+s.metrics.length,0));
  const inspect = (row: CompactRow) => { if (onInspect) onInspect(row.id); else void store.selectMon(row.id); };
  function openView(next: CompareView) {
    if (next === viewId) return;
    onNavigate?.();
    viewId = next;
  }
</script>

<div id="compareTray" class="compare-desk" bind:this={desk}>
  <header class="desk-header">
    <div>
      <h2>Compare candidates</h2>
      <p class="ui-note">Preview one slot. No picks recorded.</p>
    </div>
    <div class="search-area">
      <DraftFlowPickSearch rows={store.data} label="Add a candidate" resultsLabel="Candidates to compare"
        placeholder="Type a Pokémon or form…" focusOnMount={false}
        status={r => ({ label: ids.has(r.id) ? 'Already pinned' : rows.length >= 6 ? 'All six slots filled' : undefined,
          disabled: ids.has(r.id) || rows.length >= 6 })} onpick={id => { if (!ids.has(id) && rows.length < 6) store.toggleCompare(id); }} />
      <small aria-live="polite">{rows.length} / 6 pinned{rows.length === 6 ? ' · Remove a pick to add one.' : ''}</small>
    </div>
  </header>
  {#if !rows.length}
    <div class="blank">
      <span class="eyebrow">No candidates pinned</span>
      <h3>Which pick earns the slot?</h3>
      <p>Search or pin two picks from the Board.</p>
    </div>
  {:else}
    <div class="perspectives" role="group" aria-label="Comparison views">
      {#each views as v (v.id)}
        <button type="button" aria-pressed={viewId === v.id} onclick={() => openView(v.id)}>{v.label}</button>
      {/each}
    </div>
    <div class="view-heading">
      <div>
        <h3>{view.title}</h3>
        <p>{view.note}</p>
      </div>
      {#if rows.length > 1}
        <div class="controls">
          {#if viewId === 'stats' || viewId === 'draft'}
            <label class="ref-label">Reference
              <select class="input" value={ref.id} onchange={e => { requestedRef = e.currentTarget.value; }}>
                {#each rows as row (row.id)}<option value={row.id}>{row.n}</option>{/each}
              </select>
            </label>
          {/if}
          <label class="diff"><input id="compareDiffOnly" type="checkbox" bind:checked={store.compareDiffOnly} /> Differences only</label>
        </div>
      {/if}
    </div>
    {#if viewId === 'stats'}
      <div class="context"><span>Shared scale <b>0–{statMax}</b></span>
        <span>{rows.length > 1 ? 'Deltas vs. ' + ref.n : 'Pin a second pick.'}</span></div>
    {:else if viewId === 'draft'}
      <div class="context"><span>{live ? 'Drafted roster' : 'Current plan'}</span><span>{#if budgetStatus === 'unknown'}Budget unavailable{:else}<b>{budgetStatus === 'estimated' ? '≈' : ''}{points(left)}</b> left{/if}</span><span><b>{slotsLeft}</b> open {slotsLeft === 1 ? 'slot' : 'slots'}</span></div>
    {:else if viewId === 'evidence'}
      <div class="context">
        <label class="ref-label">Data source
          <select class="input" value={store.evidenceLens || 'combined'} onchange={e => store.setLens(e.currentTarget.value as DraftLens)}>
            {#if !publicProfile}<option value="combined">Both</option>{/if}
            <option value="tournament">{publicProfile ? 'Current tournament' : 'Tournament only'}</option>
            <option value="smogon">{publicProfile ? 'Historical reference' : 'Ranked only'}</option>
          </select>
        </label>
        <span>Also applies to the Draft Board.</span>
      </div>
    {:else if viewId === 'roles' && rows.length > 1}
      <div class="context"><span><b>{roles.shared.length}</b> shared roles</span><span><b>{roles.other.length}</b> distinguishing roles</span></div>
    {/if}
    {#if onlyDiff && hiddenCount}<p class="filter-note" role="status">{hiddenCount} identical {hiddenCount === 1 ? 'row' : 'rows'} hidden in this view.</p>{/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (The data grid can be scrolled by keyboard in both directions.) -->
    <div class="comparison-scroll" role="region" aria-label="Candidate comparison table" tabindex="0" onfocusin={keepCandidateFocusVisible}>
      <table style={'--candidates:' + rows.length}>
        <caption class="sr-only">{view.label}: individual draft candidates</caption>
        <colgroup><col class="measure-col" />{#each rows as row (row.id)}<col />{/each}</colgroup>
        <thead><tr>
          <th scope="col" class="axis-head">Candidate</th>
          {#each rows as row (row.id)}
            <th scope="col" data-candidate={row.id}>
              <div class="candidate-top"><SpriteIcon {row} /><button type="button" class="unpin" data-compare-del={row.id}
                aria-label={'Remove ' + row.n} title={'Unpin ' + row.n} onclick={() => { void unpin(row); }}>×</button></div>
              <button type="button" class="inspect" aria-label={'Inspect ' + row.n + ' on the Board'} title="Inspect on the Board" onclick={() => inspect(row)}>{row.n}</button>
              <div class="candidate-meta"><span class="price">{row.c == null ? 'Unpriced' : row.c + 'p'}</span>
                {#each typesOf(row) as type (type)}<TypeChip typeName={type} />{/each}</div>
            </th>
          {/each}
        </tr></thead>
        {#each visible as section (section.title)}
          <tbody>
            <tr class="section-heading"><th scope="rowgroup" colspan={rows.length+1}>{section.title}</th></tr>
            {#each section.metrics as metric (metric.label)}
              <tr data-metric={metric.label}>
                <th scope="row">{metric.displayLabel ?? metric.label}</th>
                {#each metric.cells as cell, i (rows[i].id)}
                  {@const offset = relative(cell.value, metric.cells[refIndex]?.value)}
                  <td>
                    {#if cell.tags?.length}
                      <div class="tags">{#each cell.tags as type (type)}<TypeChip typeName={type} />{/each}</div>
                    {:else}
                      <div class="reading" class:is-number={cell.value != null}>
                        <span class:unknown={cell.label === absent}>{cell.label}</span>
                        {#if offset && i !== refIndex && rows.length > 1}
                          <span class="delta" aria-label={(offset === 'Tie' ? 'Tied with ' : offset + ' vs. ') + ref.n}>{offset}</span>
                        {/if}
                      </div>
                      {#if cell.bar && cell.value != null}
                        <div class="track" aria-hidden="true"><i style={'width:' + (cell.value/statMax*100) + '%'}></i></div>
                      {/if}
                    {/if}
                    {#if cell.detail}<span class="detail">{cell.detail}</span>{/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>
    </div>
    {#if !visible.length}<p class="blank">No differences. Turn off Differences only to see all.</p>{/if}
  {/if}
</div>

<style>
  .compare-desk { min-width: 0; max-width: 100%; color: var(--text); container-type: inline-size; }
  h2,h3,p { margin: 0; }
  h2 { font-size: clamp(1.35rem, 1.1rem + 1vw, 2rem); font-weight: normal; line-height: 1.12; }
  h3 { font-size: 1.18rem; font-weight: normal; }
  p,small,.detail { color: var(--muted); line-height: 1.42; }
  .desk-header,.view-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px 24px; }
  .desk-header { padding: clamp(12px, 2vw, 24px); border: 1px solid var(--line2); border-inline-start: 3px solid var(--accent); background: var(--panel2); }
  .desk-header > div:first-child { flex: 1 1 20rem; }
  .desk-header p,.view-heading p { margin-top: 4px; max-width: 76ch; }
  .eyebrow { display: block; color: var(--accent); font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 4px; }
  .search-area { flex: 0 1 21rem; min-width: 0; max-width: 100%; position: relative; }
  .search-area :global(.df-direct-pop) { position: absolute; z-index: 5; inset: 100% 0 auto; box-shadow: 0 6px 0 var(--bg); }
  .search-area small { display: block; margin-top: 4px; }
  .perspectives { display: flex; flex-wrap: wrap; gap: 5px; margin: 14px 0; }
  .perspectives button,.unpin,.inspect { font: inherit; color: var(--text); }
  .perspectives button { padding: 6px 12px; background: var(--surface-inset); border: 1px solid var(--line2); border-radius: var(--radius); min-height: 34px; }
  .perspectives button[aria-pressed="true"] { box-shadow: inset 0 -2px var(--accent); border-color: var(--accent); background: var(--panel2); color: var(--accent); }
  .perspectives button:hover,.unpin:hover,.inspect:hover { color: var(--accent); }
  .view-heading { margin: 0 0 12px; align-items: end; }
  .view-heading > div:first-child { flex: 1 1 30rem; }
  .controls,.context,.diff,.candidate-meta,.tags { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
  .controls { gap: 8px 14px; min-width: 0; }
  .ref-label { display: grid; gap: 2px; min-width: 0; font-size: .85rem; color: var(--muted); }
  .ref-label select { width: 100%; max-width: 100%; color: var(--text); }
  .diff { min-height: 30px; }
  .context { border-inline-start: 2px solid var(--line2); padding: 3px 8px; margin: 0 0 10px; gap: 3px 18px; color: var(--muted); }
  .context b { color: var(--text); }
  .blank { margin-top: 12px; padding: 20px; border: 1px dashed var(--line2); }
  .blank p { margin-top: 6px; max-width: 67ch; }
  .filter-note { margin: 6px 0; }
  .comparison-scroll { width: 100%; max-height: max(26rem, 68dvh); overflow: auto; border: 1px solid var(--line2); background: var(--panel); }
  table { --measure: 12rem; --column: 11rem; width: 100%; min-width: calc(var(--measure) + var(--candidates) * var(--column)); table-layout: fixed; border-collapse: separate; border-spacing: 0; text-align: left; font-size: var(--fs-sm); }
  .measure-col { width: var(--measure); }
  th,td { text-align: left; font-weight: normal; padding: 8px 12px; vertical-align: middle; overflow-wrap: break-word; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); }
  thead th { position: sticky; top: 0; z-index: 2; background: var(--panel2); vertical-align: bottom; border-bottom-color: var(--line2); }
  thead .axis-head { left: 0; z-index: 3; }
  tbody th[scope="row"] { position: sticky; left: 0; z-index: 1; background: var(--panel); }
  .candidate-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 5px; }
  .candidate-top :global(.mon-sprite), .candidate-top :global(.mon-sprite img) { width: 48px; height: 48px; }
  .unpin { width: 28px; height: 28px; line-height: 1; border: 1px solid var(--line2); color: var(--muted); background: var(--surface-inset); border-radius: var(--radius); }
  .inspect { display: inline-block; text-align: left; background: transparent; border: 0; padding: 3px 0; min-height: 27px; overflow-wrap: anywhere; text-decoration: underline; text-underline-offset: 3px; }
  .candidate-meta { min-height: 24px; gap: 3px 4px; font-size: .9rem; }
  .price { color: var(--cost); font-variant-numeric: tabular-nums; }
  .section-heading th { padding-block: 5px; color: var(--accent); background: var(--surface-inset); }
  .reading { line-height: 1.3; }
  .reading.is-number { display: flex; align-items: baseline; gap: 4px 8px; flex-wrap: wrap; font-variant-numeric: tabular-nums; }
  .is-number > span:first-child { font-size: 1.1rem; }
  .delta { font-size: .82rem; color: var(--muted); }
  .track { width: 100%; height: 5px; margin: 5px 0 1px; background: var(--line); }
  .track i { display: block; height: 100%; background: var(--accent); }
  .detail { display: block; margin-top: 3px; font-size: .9rem; }
  .unknown { color: var(--muted); }
  .tags { gap: 3px; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
  @container (max-width: 44rem) {
    .desk-header { padding: 12px; }
    .search-area { flex: 1 1 100%; }
    .perspectives button { padding: 4px 8px; }
    table { --measure: clamp(5rem, 26cqi, 6rem); --column: clamp(6rem, 36cqi, 8.25rem); }
    th,td { padding: 7px; }
    .candidate-top :global(.mon-sprite), .candidate-top :global(.mon-sprite img) { width: 34px; height: 34px; }
  }
  @media (max-height: 40rem) {
    .comparison-scroll { max-height: calc(100dvh - var(--planner-chrome, 5.5rem) - 1rem); }
  }
  @media (forced-colors: active) {
    .track { border: 1px solid CanvasText; }
    .track i { background: CanvasText; forced-color-adjust: none; }
    .perspectives button[aria-pressed="true"] { border: 2px solid Highlight; }
  }
</style>
