<script lang="ts">
  import { tick } from 'svelte';
  import { legal } from '../../shared/scoring.ts';
  import TransactionsPanel from './TransactionsPanel.svelte';
  import CoachRosterEditor from './CoachRosterEditor.svelte';
  import CoachRoster from './CoachRoster.svelte';
  import { exportJson } from '../lib/export.ts';
  import { store } from '../lib/state.svelte.ts';
  let { onInspect, initialCoach = '' }: { onInspect?: (id: string) => void; initialCoach?: string } = $props();
  const name = (id: string) => store.dataById.get(id)?.n ?? id;
  const coachName = (id: string) => store.draftState.coaches.find(team => team.id === id)?.name ?? id;
  const transactions = $derived(store.draftState.transactions.slice().reverse());

  const picks = $derived(store.turnHistory.map(turn => ({
    ...turn,
    ...(turn.kind === 'pick' ? { pokemon: name(turn.pokemonId) } : {}),
    coach: coachName(turn.coachId),
  })));
  let selectedCoach = $state<string | null>(null);
  const coach = $derived(selectedCoach ?? initialCoach);
  let open = $state<{pick: number; before: string | null; coachId: string} | null>(null);
  let query = $state('');
  let replacement = $state('');
  const options = $derived(store.data.filter(row => legal(row) && row.c != null && row.id !== open?.before &&
    (row.id === replacement || row.n.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b) => a.n.localeCompare(b.n)));
  const preview = $derived(open && replacement ? store.previewCorrection(open.pick, replacement) : null);
  function begin(pick: number, before: string | null, coachId: string) {
    open = {pick,before,coachId}; query = ''; replacement = '';
    void tick().then(() => document.getElementById('correctionSearch')?.focus());
  }
  function close() {
    const id = open?.pick;
    open = null;
    void tick().then(() => document.getElementById('edit-pick-' + id)?.focus());
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!open || !preview?.ok || store.turnHistory[open.pick - 1]?.coachId !== open.coachId) return;
    if (store.correctRecordedPick(open.pick, open.before, replacement)) close();
  }
  const visible = $derived(picks.slice().reverse().filter(pick => !coach || pick.coachId === coach));
</script>

<h3 id="draft-history-heading" tabindex="-1">Pick history</h3>
  <div class="log-controls">
    <label for="history-coach">Coach</label> <select id="history-coach" value={coach} onchange={(event) => { selectedCoach = event.currentTarget.value; open = null; }}>
      <option value="">All coaches</option>
      {#each store.draftState.coaches as team, index (team.id)}
        <option value={team.id}>{team.name}{store.draftState.coaches.filter(other => other.name === team.name).length > 1 ? ' (seat ' + (index + 1) + ')' : ''}</option>
      {/each}
    </select>
    <button type="button" class="btn small" disabled={!picks.length} onclick={() => exportJson(picks, 'CTCL_M-D_Draft_Log.json')}>Export draft history</button>
  </div>
  {#if coach}
    <section aria-label={'Current roster for ' + coachName(coach)}>
      <h4>{coachName(coach)}'s roster</h4>
      <CoachRoster ids={store.rosters[coach] ?? []} />
      {#key coach}<CoachRosterEditor coachId={coach} />{/key}
    </section>
  {/if}
  {#if store.draftState.completedAt}
    <details class="manage-moves">
      <summary>Record a trade or free-agent swap</summary>
      {#key coach}<TransactionsPanel initialCoach={coach} />{/key}
    </details>
  {/if}
{#if picks.length}
  <ol class="pick-history" reversed aria-label="Recorded draft turns">
    {#each visible as entry (entry.pick)}
      <li value={entry.pick}>
        <span class="muted">Round {entry.round} · {entry.coach}</span>
        {#if entry.kind === 'pass'}
          <span class="passed">Passed</span>
        {:else}
          <button type="button" class="link-btn" disabled={!store.dataById.has(entry.pokemonId)} onclick={() => onInspect ? onInspect(entry.pokemonId) : void store.selectMon(entry.pokemonId)}>{entry.pokemon}</button>
          <span>{entry.cost}p</span>
        {/if}
        <button id={'edit-pick-' + entry.pick} type="button" class="btn small"
          aria-label={(entry.kind === 'pick' ? 'Correct pick ' : 'Fill passed pick ') + entry.pick + ' for ' + entry.coach}
          aria-expanded={open?.pick === entry.pick}
          onclick={() => open?.pick === entry.pick ? close() : begin(entry.pick, entry.kind === 'pick' ? entry.pokemonId : null, entry.coachId)}>
          {entry.kind === 'pick' ? 'Correct pick' : 'Fill pass'}
        </button>
        {#if open?.pick === entry.pick}
          <form class="correction" onsubmit={save}>
            <p class="muted">Only pick #{entry.pick} changes. Later turns stay in place.</p>
            <label class="field">Find a replacement
              <input id="correctionSearch" type="search" bind:value={query} />
            </label>
            <label class="field">Replacement form
              <select bind:value={replacement}>
                <option value="">Choose a priced form</option>
                {#each options as row (row.id)}<option value={row.id}>{row.n} ({row.c}p)</option>{/each}
              </select>
            </label>
            <p class="muted" aria-live="polite">{#if preview?.ok}{entry.coach}: {preview.before} to {preview.after} / {store.pointCap} points.{:else if preview?.ok === false}{preview.reason}{:else if !options.length}No matching forms.{/if}</p>
            <div class="log-controls">
              <button type="submit" class="btn small" disabled={!preview?.ok}>Save correction</button>
              <button type="button" class="btn small" onclick={close}>Cancel</button>
            </div>
          </form>
        {/if}
      </li>
    {:else}<li>No picks for this coach.</li>{/each}
  </ol>
{:else}
  <p class="muted">No picks recorded yet.</p>
{/if}

{#if transactions.length}
  <section aria-label="Roster transaction history">
    <h3>Roster transactions</h3>
    <p class="muted">Roster edits and league moves. Picks stay unchanged.</p>
    <ol class="pick-history" reversed>
      {#each transactions as tx, index (`${tx.at}-${index}`)}
        <li>
          <span>{#if tx.type === 'free-agent'}Free agent: {coachName(tx.coachId ?? store.userCoach?.id ?? '')} dropped {name(tx.drop)}; added {name(tx.add)}.
          {:else if tx.type === 'trade'}Trade: {coachName(tx.userId)} sent {name(tx.give)} to {coachName(tx.partnerId)} for {name(tx.get)}.
          {:else if tx.type === 'roster-add'}Roster edit: {coachName(tx.coachId)} added {name(tx.pokemonId)}{tx.pickPosition ? ' (pick #' + tx.pickPosition + ')' : ''}.
          {:else}Roster edit: {coachName(tx.coachId)} removed {name(tx.pokemonId)}.{/if}</span>
          <time datetime={tx.at}>{tx.at.slice(0, 10)}</time>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .log-controls { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  select, input { max-width: 100%; min-width: 0; }
  .correction { display: grid; gap: .35rem; padding: .5rem; border: 1px solid var(--line2); margin-top: .35rem; }
  .correction p, h4 { margin: .35rem 0; }
  .correction label { min-width: 0; }
  .manage-moves { padding: .5rem 0; }
  summary { cursor: pointer; }
  .pick-history { padding-left: 1.85rem; }
  li { border-bottom: 1px solid var(--line); padding: .35rem 0; overflow-wrap: anywhere; }
  .passed { margin-left: .35rem; }
  li button { margin: 0 .35rem; }
</style>
