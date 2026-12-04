<script lang="ts">
  import { exportJson } from '../lib/export.ts';
  import { store } from '../lib/state.svelte.ts';
  let { onInspect }: { onInspect?: (id: string) => void } = $props();
  const name = (id: string) => store.dataById.get(id)?.n ?? id;
  const coachName = (id: string) => store.draftState.coaches.find(team => team.id === id)?.name ?? id;
  const transactions = $derived(store.draftState.transactions.slice().reverse());

  const picks = $derived(store.draftState.picks.map((pick, index) => ({
    pick: index + 1, round: pick.round, pokemonId: pick.pokemonId, cost: pick.cost, coachId: pick.coachId,
    pokemon: store.dataById.get(pick.pokemonId)?.n ?? pick.pokemonId,
    coach: store.draftState.coaches.find(coach => coach.id === pick.coachId)?.name ?? pick.coachId,
  })));
  let coach = $state('');
  const visible = $derived(picks.slice().reverse().filter(pick => !coach || pick.coachId === coach));
</script>

<h3>Pick history</h3>
{#if picks.length}
  <div class="log-controls">
    <label>Coach <select bind:value={coach}>
      <option value="">All coaches</option>
      {#each store.draftState.coaches as team, index (team.id)}
        <option value={team.id}>{team.name}{store.draftState.coaches.filter(other => other.name === team.name).length > 1 ? ' (seat ' + (index + 1) + ')' : ''}</option>
      {/each}
    </select></label>
    <button type="button" class="btn small" onclick={() => exportJson(picks, 'CTCL_M-D_Draft_Log.json')}>Export all picks</button>
  </div>
  <ol class="pick-history" reversed aria-label="Recorded picks">
    {#each visible as entry (entry.pick)}
      <li value={entry.pick}>
        <span class="muted">Round {entry.round} · {entry.coach}</span>
        <button type="button" class="link-btn" disabled={!store.dataById.has(entry.pokemonId)} onclick={() => onInspect ? onInspect(entry.pokemonId) : void store.selectMon(entry.pokemonId)}>{entry.pokemon}</button>
        <span>{entry.cost}p</span>
      </li>
    {:else}<li>No picks for this coach.</li>{/each}
  </ol>
{:else}
  <p class="muted">No picks recorded yet.</p>
{/if}

{#if transactions.length}
  <section aria-label="Roster transaction history">
    <h3>Roster transactions</h3>
    <p class="muted">Post-draft moves. Original picks stay unchanged.</p>
    <ol class="pick-history" reversed>
      {#each transactions as tx, index (`${tx.at}-${index}`)}
        <li>
          {#if tx.type === 'free-agent'}Free agent: dropped {name(tx.drop)}; added {name(tx.add)}.
          {:else}Trade: {coachName(tx.userId)} sent {name(tx.give)} to {coachName(tx.partnerId)} for {name(tx.get)}.{/if}
          <time datetime={tx.at}>{tx.at.slice(0, 10)}</time>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .log-controls { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  select { max-width: 100%; }
  .pick-history { padding-left: 1.85rem; }
  li { border-bottom: 1px solid var(--line); padding: .35rem 0; overflow-wrap: anywhere; }
  li button { margin: 0 .35rem; }
</style>
