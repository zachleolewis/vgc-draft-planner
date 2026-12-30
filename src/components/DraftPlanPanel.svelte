<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { store } from '../lib/state.svelte.ts';
  import type { CompactRow } from '../../shared/types.ts';
  import { roleMatches } from '../lib/rolePreview.ts';
  import { formsCanPair, isMegaForm } from '../lib/battleMega.ts';
  import { isRetiredRole } from '../lib/roleAliases.ts';
  import { completionPrices, pickFitsCompletion, pointsToFill, pricedDraftOption } from '../lib/draftWorkbench.ts';
  import RoleChecklistPanel from './RoleChecklistPanel.svelte';
  import TeammateSuggestions from './TeammateSuggestions.svelte';

  let { onBattleSix }: { onBattleSix: () => void } = $props();
  let page = $state<'plan' | 'teammates'>('plan');
  let selectedGoal = $state('');
  let swapId = $state('');
  let anchorId = $state('');
  const planning = $derived(store.draftState.mode === 'pre-draft');
  const roster = $derived(store.userRoster.map(id => store.dataById.get(id)).filter((r): r is CompactRow => Boolean(r)));
  const swap = $derived(planning ? roster.find(row => row.id === swapId) : undefined);
  const selected = $derived(store.selectedRow);
  const taken = $derived(new Set(roster.map(store.rosterKeyFor)));
  const unavailable = (row: CompactRow, ignore?: string) => Boolean(store.draftConflict(row, store.userCoach?.id, ignore));
  const prices = $derived(completionPrices(store.data, taken, row => unavailable(row), store.rosterKeyFor));
  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const remaining = $derived(store.pointCap - (store.userCoach ? store.spentFor(store.userCoach.id) : 0));
  const slots = $derived(Math.max(0, store.pickCount - store.userRoster.length));
  const floor = $derived(pointsToFill(prices, slots));
  const candidate = $derived.by(() => {
    if (!selected) return null;
    if (budgetStatus === 'unknown') return { error: 'Budget unknown: a past price is missing.', points: null, reserve: null, roster };
    const current = roster.filter(row => row.id !== swap?.id);
    if (!pricedDraftOption(selected)) return { error: 'This form is not draftable.', points: null, reserve: null, roster: current };
    if (swap?.id === selected.id) return { error: 'Choose a different Pokémon.', points: null, reserve: null, roster: current };
    const otherTaken = swap ? new Set([...taken].filter(species => species !== store.rosterKeyFor(swap))) : taken;
    if (unavailable(selected, swap?.id)) return { error: 'Species already rostered.', points: null, reserve: null, roster: current };
    const spotsAfter = slots + Number(Boolean(swap)) - 1;
    if (spotsAfter < 0) return { error: 'Roster full. Choose a replacement.', points: null, reserve: null, roster: current };
    const after = remaining + (swap?.c ?? 0) - selected.c;
    return { error: '', points: after, reserve: pointsToFill(swap ? completionPrices(store.data, otherTaken, row => unavailable(row, swap?.id), store.rosterKeyFor) : prices, spotsAfter, store.rosterKeyFor(selected)), roster: [...current, selected] };
  });
  const goals = $derived(Object.keys(store.draftState.roleNeeds).filter(role =>
    store.draftState.roleNeeds[role] && (!isRetiredRole(role) || store.defaultRoles.includes(role))));
  const goalStatus = $derived.by(() => goals.map(role => {
    const holders = roster.filter(row => roleMatches(row, role));
    const choices = store.data.filter(row => pricedDraftOption(row) && !unavailable(row) && pickFitsCompletion(row, prices, slots, remaining, store.rosterKeyFor(row)) && roleMatches(row, role));
    return { role, holders, choices, count: new Set(choices.map(store.rosterKeyFor)).size };
  }).sort((a, b) => Number(Boolean(a.holders.length)) - Number(Boolean(b.holders.length)) || a.count - b.count || a.role.localeCompare(b.role)));
  const options = $derived.by(() => {
    const choices = goalStatus.find(goal => goal.role === selectedGoal)?.choices ?? [];
    return [...choices].sort((a, b) => (store.scoreFor(b.id) ?? -1) - (store.scoreFor(a.id) ?? -1) || a.n.localeCompare(b.n));
  });
  const modes = [
    { name: 'Snow', setter: 'Snow setter', payoff: 'Snow beneficiary' },
    { name: 'Rain', setter: 'Rain setter', payoff: 'Rain beneficiary' },
    { name: 'Trick Room', setter: 'Trick Room setter', payoff: 'Trick Room attacker' },
  ];

  function modeState(rows: CompactRow[], setter: string, payoff: string) {
    const setters = rows.filter(row => roleMatches(row, setter));
    const payoffs = rows.filter(row => roleMatches(row, payoff));
    if (setters.some(a => payoffs.some(b => formsCanPair(a, b)))) return 'Setter + partner';
    if (setters.some(a => payoffs.some(b => a.s !== b.s))) return 'These forms Mega Evolve separately';
    if (setters.length && payoffs.length) return 'Both on one species';
    if (setters.length) return 'Setter only';
    if (payoffs.length) return 'Payoff only';
    return 'Not represented';
  }

  function changes(rows: CompactRow[]) {
    const covered = (team: CompactRow[], role: string) => team.some(row => roleMatches(row, role));
    return {
      adds: goals.filter(role => !covered(roster, role) && covered(rows, role)),
      loses: goals.filter(role => covered(roster, role) && !covered(rows, role)),
    };
  }
</script>

<div class="plan-tools" aria-label="Plan views">
  <button class="btn small" type="button" aria-pressed={page === 'plan'} onclick={() => page = 'plan'}>Roster plan</button>
  <button class="btn small" type="button" aria-pressed={page === 'teammates'} onclick={() => page = 'teammates'}>Teammates</button>
  <button class="btn small" type="button" onclick={onBattleSix}>Battle six</button>
</div>

{#if page === 'teammates'}
  <TeammateSuggestions {roster} claimed={taken} points={remaining} {slots} {goals} bind:anchorId />
{:else}
  <h3>{planning ? 'Your draft plan' : 'Your roster plan'}</h3>
  <p class="budget-line">
    {#if budgetStatus === 'unknown'}Budget unavailable: past pick price unknown.
    {:else if !slots}Roster filled.
    {:else if floor == null}Too few eligible species left.
    {:else if floor > remaining}Cheapest completion costs {floor}p, {floor - remaining}p over the remaining budget.
    {:else}Reserve at least <strong>{floor}p</strong> to fill the open slots. <strong>{remaining - floor}p</strong> above that floor.
    {/if}
  </p>
  {#if budgetStatus === 'estimated'}<p class="muted">Some old prices are estimates.</p>{/if}
  <p class="muted">Uses today’s priced pool, before future picks or role goals.</p>

  <section class="work-card" aria-label="Try a pick">
    <h3>Try a pick</h3>
    {#if !selected}
      <p class="muted">Select a Pokémon to preview. No pick recorded.</p>
    {:else}
      <strong>{selected.n} {selected.c == null ? '' : '· ' + selected.c + 'p'}</strong>
      {#if planning && roster.length}
        <label class="swap-label">Scenario
          <select bind:value={swapId}>
            <option value="">Add to plan</option>
            {#each roster as row (row.id)}
              <option value={row.id}>Replace {row.n} ({row.c}p)</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if candidate?.error}<p class="muted">{candidate.error}</p>
      {:else if candidate}
        {@const change = changes(candidate.roster)}
        <p>{candidate.points}p left after the pick.
          {#if candidate.reserve == null}Not enough species remain to finish.
          {:else if candidate.points < candidate.reserve}<strong class="warning">Needs {candidate.reserve - candidate.points}p more to finish.</strong>
          {:else}{candidate.reserve}p minimum to finish.
          {/if}
        </p>
        {#if selected && isMegaForm(selected) && candidate.roster.some(row => row.id !== selected.id && isMegaForm(row))}
          <p class="muted">Draft both; Mega Evolve only one per battle.</p>
        {/if}
        <p class="muted">{change.adds.length ? 'Adds: ' + change.adds.map(roleLabel).join(', ') + '.' : 'No new tracked goals.'}
          {change.loses.length ? ' Loses: ' + change.loses.join(', ') + '.' : ''}</p>
      {/if}
      {#if pricedDraftOption(selected)}
        <div class="plan-tools">
          <button class="btn small" type="button" onclick={() => { anchorId = selected.id; page = 'teammates'; }}>Find teammates</button>
        </div>
      {/if}
    {/if}
  </section>

  <details class="work-card">
    <summary>Team modes</summary>
    <p class="muted">Roles may use different builds.</p>
    <dl>
      {#each modes as mode (mode.name)}
        <div><dt>{mode.name}</dt><dd>{modeState(roster, mode.setter, mode.payoff)}
          {#if candidate && !candidate.error && modeState(roster, mode.setter, mode.payoff) !== modeState(candidate.roster, mode.setter, mode.payoff)}
            → {modeState(candidate.roster, mode.setter, mode.payoff)} if picked
          {/if}</dd></div>
      {/each}
    </dl>
  </details>

  <section class="work-card" aria-label="Role goals">
    <h3>Role goals</h3>
    {#if !goalStatus.length}<p class="muted">Edit goals to set alerts.</p>{/if}
    {#each goalStatus as goal (goal.role)}
      <div class="goal-row">
        <span>{roleLabel(goal.role)}</span>
        {#if goal.holders.length}
          <span class="muted">{goal.holders.map(row => row.n).join(', ')}</span>
        {:else}
          <button
            class="btn small"
            class:goal-empty={goal.count === 0}
            type="button"
            aria-pressed={selectedGoal === goal.role}
            onclick={() => selectedGoal = selectedGoal === goal.role ? '' : goal.role}
          >{goal.count} options</button>
        {/if}
      </div>
      {#if selectedGoal === goal.role && !goal.holders.length}
        {#if options.length}
          <ul class="goal-candidates" aria-label={roleLabel(goal.role) + ' candidates'}>
            {#each options as row (row.id)}
              <li><button class="link-btn" type="button" onclick={() => void store.selectMon(row.id)}>{row.n}</button>
                <span>{row.c}p</span>
                {#if row.rp?.some(entry => entry.role === goal.role && entry.evidence?.kind === 'submitted')}
                  <span class="muted">Submitted</span>
                {:else}<span class="muted">Role tag</span>{/if}
              </li>
            {/each}
          </ul>
        {:else}<p class="muted">No priced match fits your slots and points.</p>{/if}
      {/if}
    {/each}
    <p class="muted">Counts affordable species that leave a full roster possible. Roles may need different builds.</p>
    <details><summary>Edit goals</summary><RoleChecklistPanel section="roles" /></details>
  </section>

{/if}

<style>
  .plan-tools { display: flex; gap: .35rem; flex-wrap: wrap; margin: .2rem 0 .6rem; }
  p { margin: .35rem 0 .6rem; line-height: 1.5; overflow-wrap: anywhere; }
  h3 { margin: .2rem 0 .45rem; color: var(--accent); }
  .work-card { border-top: 1px solid var(--line); padding: .65rem 0; }
  .work-card :global(summary) { cursor: pointer; color: var(--accent); }
  .swap-label { display: flex; align-items: center; gap: .45rem; margin: .5rem 0; flex-wrap: wrap; }
  select { max-width: 100%; min-width: 0; }
  dl div, .goal-row, .goal-candidates li { display: flex; gap: .4rem; flex-wrap: wrap; align-items: baseline; justify-content: space-between; }
  dt { font-weight: bold; }
  .goal-empty {
    color: var(--muted);
    border-color: var(--line);
    border-style: dashed;
    background: transparent;
  }
  dd { margin: 0; }
  .goal-row { border-bottom: 1px solid var(--line); padding: .35rem 0; }
  .goal-candidates { padding: .3rem; margin: .2rem 0; max-height: 14rem; overflow: auto; }
  .warning { color: var(--bad); }
</style>
