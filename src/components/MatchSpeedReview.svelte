<script lang="ts">
  import { parseNotebookTeam } from '../lib/matchNotebookPrep.ts';
  import { possibleOpponentSpeed } from '../lib/matchSpeedReview.ts';

  let { teamPaste, opponentNames }: { teamPaste: string; opponentNames: string[] } = $props();
  let open = $state(false);
  let ownName = $state('');
  let opponent = $state('');
  let first = $state('own');
  let comparable = $state(false);
  let trickRoom = $state(false);
  let ownTailwind = $state(false);
  let opponentTailwind = $state(false);
  let opponentScarf = $state(false);
  let ownMega = $state(false);
  const team = $derived(open ? parseNotebookTeam(teamPaste).sets : []);
  const own = $derived(team.find(set => set.name === ownName) ?? team[0]);
  const result = $derived(comparable && own && opponent.trim()
    ? possibleOpponentSpeed(own, opponent.trim(), { ownFirst: first === 'own', trickRoom, ownTailwind, opponentTailwind, opponentScarf, ownMega })
    : null);

  function range(first: number, last: number) {
    return first === last ? String(first) : first + '–' + last;
  }
</script>

<details ontoggle={event => open = event.currentTarget.open}>
  <summary>Review a Speed observation</summary>
  {#if open}
    <p class="help">Choose two Pokémon from one completed turn. Enter the forms and field effects they had when they acted.</p>
    <div class="speed-fields">
      <label>Your Pokémon
        <select value={own?.name} onchange={event => { ownName = event.currentTarget.value; ownMega = false; }}>
          {#each team as set (set.name)}<option value={set.name}>{set.name}</option>{/each}
        </select>
      </label>
      <label>Opponent Pokémon
        <input list="speed-review-opponents" placeholder="Name or Mega form" maxlength="100" bind:value={opponent} />
      </label>
      <datalist id="speed-review-opponents">
        {#each [...new Set(opponentNames)] as name (name)}<option value={name}></option>{/each}
      </datalist>
      <label>Who acted first?
        <select bind:value={first}><option value="own">Your Pokémon</option><option value="opponent">Opponent</option></select>
      </label>
    </div>
    <div class="speed-factors">
      {#if own?.item?.endsWith('ite')}<label><input type="checkbox" bind:checked={ownMega} /> Your Pokémon had Mega Evolved</label>{/if}
      <label><input type="checkbox" bind:checked={ownTailwind} /> Your Tailwind</label>
      <label><input type="checkbox" bind:checked={opponentTailwind} /> Opponent Tailwind</label>
      <label><input type="checkbox" bind:checked={opponentScarf} /> Assume opponent Choice Scarf</label>
      <label><input type="checkbox" bind:checked={trickRoom} /> Trick Room</label>
    </div>
    <label><input type="checkbox" bind:checked={comparable} /> Both actions had equal priority and no other effects changed their Speed or turn order.</label>
    {#if result}
      <p>Your effective Speed was {result.ownSpeed}. A Speed tie could explain a single observation.</p>
      <ul>
        {#each result.variants as entry (entry.label)}
          <li>{result.opponent} · {entry.label}
            {#if entry.first && entry.last}
              · {range(entry.first.points, entry.last.points)} Speed SP · raw Speed {range(entry.first.raw, entry.last.raw)}
            {:else}
              · no matching Speed investment under these assumptions
            {/if}
          </li>
        {/each}
      </ul>
    {:else if comparable && opponent.trim()}
      <p>Choose a recognized Champions form.</p>
    {/if}
  {/if}
</details>

<style>
  details { padding: var(--sp-2); border: 1px solid var(--line); }
  summary { cursor: pointer; }
  .speed-fields, .speed-factors { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-block: var(--sp-2); }
  .speed-fields label { display: grid; gap: .25rem; max-width: 100%; }
  .speed-fields :is(select, input) { max-width: 100%; }
</style>
