<script lang="ts">
  import WatchControl from './WatchControl.svelte';
  import { roleLabel } from '../lib/roleLabel.ts';
  import { untrack } from 'svelte';
  import type { CompactRow } from '../../shared/types.ts';
  import { roleMatches } from '../lib/rolePreview.ts';
  import { pricedDraftOption } from '../lib/draftWorkbench.ts';
  import { suggestTeammates, type TeammateFocus } from '../lib/teammateSuggestions.ts';
  import { store } from '../lib/state.svelte.ts';

  let { roster, claimed, points, slots, goals, anchorId = $bindable('') }: {
    roster: CompactRow[]; claimed: ReadonlySet<string>; points: number; slots: number; goals: string[]; anchorId?: string;
  } = $props();
  let focus = $state<TeammateFocus>(untrack(() => anchorId ? 'modes' : 'roles'));
  let goal = $state('');
  const firstMode = (row: CompactRow | null | undefined) => roleMatches(row, 'Trick Room attacker') ? 'Trick Room' : '';
  let mode = $state(untrack(() => firstMode(store.dataById.get(anchorId))));

  let limit = $state(6);
  const anchor = $derived(anchorId ? store.dataById.get(anchorId) : null);
  const selected = $derived(store.selectedRow);
  const activeGoal = $derived(goal && goals.includes(goal) && !roster.some(row => roleMatches(row, goal)) &&
    !roleMatches(anchor, goal) ? goal : '');
  const context = $derived({
    pool: store.data, roster, claimed, points, slots, goals, anchor,
    scoreOf: (id: string) => store.scoreFor(id),
  });
  const allMatches = $derived(suggestTeammates(context, focus, focus === 'roles' ? activeGoal : ''));
  const activeMode = $derived(focus === 'modes' && allMatches.availableModes.includes(mode) ? mode : '');
  const result = $derived(activeMode ? suggestTeammates(context, 'modes', '', activeMode) : allMatches);

  function useAnchor() {
    if (!selected) return;
    anchorId = selected.id;
    goal = '';
    limit = 6;
    focus = 'modes';
    mode = firstMode(selected);
  }
</script>

<section class="teammates" aria-labelledby="teammate-heading">
  <h3 id="teammate-heading">Teammate suggestions</h3>
  <p>Find teammates for missing roles, team modes, or switch-ins. Roster unchanged.</p>
  <div class="anchor-info">
    {#if anchor}
      <strong>{anchor.n} as anchor</strong>
      <p class="muted">{roster.some(row => row.id === anchor.id) ? 'Already on your roster.' : 'Preview reserves its slot and points.'}</p>
      <button class="btn small" type="button" onclick={() => { anchorId = ''; goal = ''; mode = ''; limit = 6; }}>Clear anchor</button>
    {:else}
      <strong>{roster.length ? 'Your current roster' : 'Your role goals'}</strong>
      <p class="muted">Select a Pokémon on the Board to build around it.</p>
    {/if}
    {#if selected && selected.id !== anchorId && pricedDraftOption(selected)}
      <button class="btn small" type="button" onclick={useAnchor}>Build around {selected.n}</button>
    {/if}
  </div>
  <div class="fit-controls">
    <label for="teammate-focus">Focus</label>
    <select id="teammate-focus" bind:value={focus} onchange={() => limit = 6}>
      <option value="roles">Open role goals</option>
      <option value="modes">Weather, terrain &amp; Trick Room</option>
      <option value="defense">Defensive type cover</option>
    </select>
    {#if focus === 'roles' && result.openGoals.length}
      <label for="teammate-goal">Role goal</label>
      <select id="teammate-goal" value={activeGoal} onchange={(event) => {goal = event.currentTarget.value; limit = 6;}}>
        <option value="">All open goals</option>
        {#each result.openGoals as name (name)}<option value={name}>{roleLabel(name)}</option>{/each}
      </select>
    {:else if focus === 'modes' && result.availableModes.length}
      <label for="teammate-mode">Team mode</label>
      <select id="teammate-mode" value={activeMode} onchange={(event) => {mode = event.currentTarget.value; limit = 6;}}>
        <option value="">All unfinished modes</option>
        {#each result.availableModes as name (name)}<option value={name}>{name}</option>{/each}
      </select>
    {/if}
  </div>
  <p class="muted method">
    {#if focus === 'defense'}Finds missing resistances and immunities from roster typing only. No abilities or damage calcs.
    {:else if focus === 'modes'}Pairs a setter with a different payoff Pokémon. No two Megas. Separate sets or tools don’t show they were used together.
    {:else}Submitted builds rank first. Extra tags don’t boost rank and may come from different sets.
    {/if}
    Ties favor more points beyond roster minimum. One form per species.
  </p>

  {#if result.message}
    <p class="empty-state" role="status">{result.message}</p>
  {:else}
    <p class="muted" role="status">{result.candidates.length} eligible species · {slots} open {slots === 1 ? 'slot' : 'slots'}</p>
    <ul class="fit-results" aria-label="Suggested teammates">
      {#each result.candidates.slice(0, limit) as item (item.row.id)}
        <li class="candidate">
          <div class="candidate-head">
            <button class="link-btn" type="button" onclick={() => void store.selectMon(item.row.id)}>{item.row.n}</button>
            <strong>{item.row.c}p</strong>
          </div>
          <p class="budget">{item.left}p left · {item.reserve}p minimum to finish</p>
          {#if focus === 'roles'}
            {#each item.gaps as gap (gap.goal)}
              <p><strong>{roleLabel(gap.goal)}</strong><br /><span class="muted">{gap.detail}</span></p>
            {/each}
            {#if item.labels.length > 1}
              <p class="muted">{item.joint?.count ? item.joint.count + '/' + item.joint.sample + ' submitted builds cover all roles shown.' : 'Roles may require different builds.'}</p>
            {/if}
          {:else if focus === 'modes'}
            {#each item.links.filter(link => link.strength === item.relevance) as link (link.mode + link.role)}
              <p><strong>{link.mode} with {link.partner}</strong><br />
                {roleLabel(link.role)} <span class="muted">· {link.evidence.detail}</span><br />
                {roleLabel(link.partnerRole)} <span class="muted">· {link.partnerEvidence.detail}</span>
              </p>
            {/each}
          {:else}
            <p><strong>Resists or is immune to:</strong> {item.cover.join(', ')}.</p>
          {/if}
          {#if item.alternateMega}<p class="muted">Another Mega option. Mega Evolve one per battle.</p>{/if}
          {#if item.shared.length}<p class="muted"><strong>Shares uncovered weakness:</strong> {item.shared.join(', ')}.</p>{/if}
          <WatchControl id={item.row.id} name={item.row.n} />
        </li>
      {/each}
    </ul>
    {#if result.candidates.length > limit}
      <button type="button" class="btn small" onclick={() => limit += 6}>Show more teammates</button>
    {/if}
  {/if}
</section>

<style>
  .teammates { min-width: 0; overflow-wrap: anywhere; }
  h3 { margin: .35rem 0 .6rem; color: var(--accent); }
  p { margin: .25rem 0 .6rem; line-height: 1.4; }
  .anchor-info, .candidate { background: var(--panel2); border: 1px solid var(--line2); padding: .5rem; }
  .anchor-info button { margin-right: .3rem; margin-bottom: .2rem; }
  .fit-controls { display: grid; gap: .25rem; margin: .6rem 0; }
  select { min-width: 0; max-width: 100%; }
  .fit-results { display: grid; gap: .45rem; list-style: none; padding: 0; margin: 0 0 .6rem; }
  .candidate-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .35rem; }
  .candidate-head .link-btn { text-align: left; }
  .budget { color: var(--cost); }
  .method { border-bottom: 1px solid var(--line); padding-bottom: .45rem; }
</style>
