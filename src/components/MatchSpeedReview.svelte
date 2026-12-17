<script lang="ts">
  import ChoiceField from './ChoiceField.svelte';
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
      <ChoiceField label="Your Pokémon" value={own?.name} onChoose={name => { ownName = name; ownMega = false; }}
        choices={team.map(set => ({ value: set.name, label: set.name }))} />
      <ChoiceField label="Opponent preview" value={opponent} placeholder="Choose Pokémon" onChoose={name => opponent = name}
        choices={[...new Set(opponentNames)].map(name => ({ value: name, label: name }))} />
      <label>Opponent Pokémon or alternate form
        <input placeholder="Name or Mega form" maxlength="100" bind:value={opponent} />
      </label>
      <ChoiceField label="Who acted first?" value={first} onChoose={value => first = value}
        choices={[{ value: 'own', label: 'Your Pokémon' }, { value: 'opponent', label: 'Opponent' }]} />
    </div>
    <fieldset class="speed-factors">
      <legend>Speed modifiers</legend>
      {#if own?.item?.endsWith('ite')}<label><input type="checkbox" bind:checked={ownMega} /> Your Pokémon had Mega Evolved</label>{/if}
      <label><input type="checkbox" bind:checked={ownTailwind} /> Your Tailwind</label>
      <label><input type="checkbox" bind:checked={opponentTailwind} /> Opponent Tailwind</label>
      <label><input type="checkbox" bind:checked={opponentScarf} /> Assume opponent Choice Scarf</label>
      <label><input type="checkbox" bind:checked={trickRoom} /> Trick Room</label>
    </fieldset>
    <label class="speed-confirm"><input type="checkbox" bind:checked={comparable} /> Both actions had equal priority and no other effects changed their Speed or turn order.</label>
    {#if result}
      <p>Your effective Speed was {result.ownSpeed}. A Speed tie could explain a single observation.</p>
      <ul class="speed-results">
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
  details { min-width: 0; padding: .65rem; border: 1px solid var(--line); background: var(--surface-inset); }
  details[open] { grid-column: 1 / -1; border-color: var(--line2); }
  summary { cursor: pointer; font-weight: 700; }
  .speed-fields, .speed-factors, .speed-results { display: grid; gap: .55rem; margin-block: .65rem; min-width: 0; }
  .speed-fields, .speed-results { grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); }
  .speed-fields label { display: grid; gap: .25rem; max-width: 100%; min-width: 0; }
  .speed-fields input { max-width: 100%; width: 100%; min-width: 0; min-height: 2.5rem; }
  .speed-factors { grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); border: 1px solid var(--line); padding: .65rem; }
  .speed-factors label, .speed-confirm { display: flex; gap: .45rem; align-items: flex-start; cursor: pointer; }
  .speed-confirm { padding: .6rem; background: var(--surface-highlight); }
  .speed-results { list-style: none; padding: 0; }
  .speed-results li { padding: .6rem; border-inline-start: 2px solid var(--sel); background: var(--surface-highlight); line-height: 1.5; overflow-wrap: anywhere; }
</style>
