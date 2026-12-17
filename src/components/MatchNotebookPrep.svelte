<script lang="ts">
  import { store } from '../lib/state.svelte.ts';
  import { defaultThreat, findNotebookSpecies, notebookOptions, parseNotebookTeam, type TargetBuild, type Threat } from '../lib/matchNotebookPrep.ts';

  interface Props {
    teamPaste: string;
    beforeLock: boolean;
    opponentRoster: string[];
    opponentPreview: string[];
    observations: string[];
    onLock: (teamPaste: string, names: string[]) => void;
    onChoose: (names: string[]) => void;
    picked: string[];
  }

  let { teamPaste, beforeLock, opponentRoster, opponentPreview, observations, onLock, onChoose, picked }: Props = $props();
  let draft = $state<string | null>(null);
  let editingThreats = $state<Threat[] | null>(null);
  let optionsOpen = $state(false);
  let tried = $state(false);
  let replacing = $state(false);
  const paste = $derived(beforeLock ? draft ?? teamPaste : teamPaste);
  const team = $derived(parseNotebookTeam(paste));
  const lockedTeam = $derived(parseNotebookTeam(teamPaste));
  const findRow = (name: string) => {
    const species = findNotebookSpecies(name);
    return store.catalogRows.find(row => row.n === name || species && row.sd === species.id);
  };

  const pool = $derived([...new Set(opponentPreview.length ? opponentPreview : opponentRoster)]);
  const observedNames = $derived(new Set(observations.flatMap(note => {
    const parts = note.split(' · ');
    const name = parts.length > 1 ? parts[0] : note.replace(/ (led|appeared)$/, '');
    const species = findNotebookSpecies(name);
    return species ? [species.name] : [];
  })));
  const observed = $derived(pool.filter(name => {
    const species = findNotebookSpecies(name);
    return species ? observedNames.has(species.name) : false;
  }));
  const modes = $derived(editingThreats ?? [...new Set([...observed, ...pool])].slice(0, 4).map(name => defaultThreat(name, findRow(name), observations)));
  const plans = $derived(optionsOpen && lockedTeam.errors.length === 0 ? notebookOptions(lockedTeam.sets, modes) : []);

  const builds: { id: TargetBuild; label: string }[] = [
    { id: 'balanced', label: 'Neutral, 16 HP / 16 Spe' },
    { id: 'fast', label: 'Timid, 32 Spe' },
    { id: 'physical-bulk', label: 'Bold, 32 HP / 32 Def' },
    { id: 'special-bulk', label: 'Calm, 32 HP / 32 SpD' },
  ];

  function toggle(name: string) {
    if (picked.includes(name)) onChoose(picked.filter(value => value !== name));
    else if (picked.length < 4) onChoose([...picked, name]);
  }

  function lock(event: SubmitEvent) {
    event.preventDefault();
    tried = true;
    if (team.errors.length === 0) {
      onLock(paste, team.sets.map(set => set.name));
      draft = null;
      tried = false;
      replacing = false;
    }
  }

  function selectThreat(name: string) {
    const threat = defaultThreat(name, findRow(name), observations);
    editingThreats = modes.some(mode => mode.name === threat.name)
      ? modes.filter(mode => mode.name !== threat.name) : [...modes, threat].slice(-4);
  }

  function updateThreat(name: string, patch: Partial<Threat>) {
    editingThreats = modes.map(mode => mode.name === name ? { ...mode, ...patch } : mode);
  }
</script>

<section aria-label="Prepare your bring four" class="notebook-prep">
  {#if beforeLock && (!teamPaste || replacing)}
    <form onsubmit={lock}>
      <label for="notebook-team-paste">Your six Champions sets</label>
      <textarea id="notebook-team-paste" rows="9" value={paste} maxlength="12000"
        oninput={event => draft = event.currentTarget.value} placeholder="Paste your six Pokémon sets here"></textarea>
      <p class="help">Use a Champions Showdown paste with Stat Points in the EVs line. This checks format, point totals and duplicate species and items. Confirm each form, ability and move combination in Champions.</p>
      {#if tried && team.errors.length}
        <ul class="prep-errors" aria-live="polite">{#each team.errors as message, index (index)}<li>{message}</li>{/each}</ul>
      {/if}
      <div class="prep-choices">
        <button class="btn" type="submit">Lock six</button>
        {#if replacing}<button class="btn" type="button" onclick={() => { draft = null; tried = false; replacing = false; }}>Cancel</button>{/if}
      </div>
    </form>
  {/if}
  {#if teamPaste}
    <div class="prep-heading">
      <h3>Choose your four</h3>
      {#if beforeLock && !replacing}<button class="btn small" type="button" onclick={() => replacing = true}>Replace locked six</button>{/if}
    </div>
    <p class="help">Select both leads first, then both reserves. Deselect one to change the order.</p>
    <div class="prep-choices">
      {#each lockedTeam.sets as set (set.name)}
        {@const index = picked.indexOf(set.name)}
        <button class="btn" type="button" aria-pressed={index >= 0} disabled={index < 0 && picked.length === 4}
          onclick={() => toggle(set.name)}>{set.name}{index >= 0 ? (index < 2 ? ' · Lead ' + (index + 1) : ' · Reserve ' + (index - 1)) : ''}</button>
      {/each}
    </div>

    <details ontoggle={event => optionsOpen = event.currentTarget.open}>
      <summary>Compare bring-four plans</summary>
      {#if pool.length}
        <p class="help">Select up to four opposing Pokémon for this scenario. Early guesses use the draft roster. Prior-game observations can seed the selection.</p>
        <div class="prep-choices">
          {#each pool as name (name)}
            {@const species = findNotebookSpecies(name)?.name ?? name}
            <button class="btn small" type="button" aria-pressed={modes.some(mode => mode.name === species)}
              onclick={() => selectThreat(name)}>{name}</button>
          {/each}
        </div>
        <details>
          <summary>Edit assumed opposing sets</summary>
          <p class="help">Recorded reveals seed the scenario first, then available usage data. Adjust transferred items, copied moves and temporary abilities before comparing. Unlisted abilities use the calculator default. Enter comma-separated moves or an item to try a matchup-specific option.</p>
          <div class="threat-grid">
            {#each modes as mode (mode.name)}
              <fieldset>
                <legend>{mode.name}</legend>
                <label>Spread <select value={mode.build} onchange={event => updateThreat(mode.name, { build: event.currentTarget.value as TargetBuild })}>
                  {#each builds as build (build.id)}<option value={build.id}>{build.label}</option>{/each}
                </select></label>
                <label>Item <input value={mode.item} oninput={event => updateThreat(mode.name, { item: event.currentTarget.value })} /></label>
                <label>Ability <input value={mode.ability ?? ''} oninput={event => updateThreat(mode.name, { ability: event.currentTarget.value })} /></label>
                <label>Moves <input value={mode.moves.join(', ')} onchange={event => updateThreat(mode.name, { moves: event.currentTarget.value.split(',').map(name => name.trim()).filter(Boolean).slice(0, 4) })} /></label>
              </fieldset>
            {/each}
          </div>
        </details>
        <p class="help">Plans rank neutral-field pressure, incoming damage and Speed at equal priority. The damage ranges assume hits and use the Champions calc. For entries missing from the bundled Champions data, the calc uses the available species, move or item data. Spreads, how the turns play out and support moves can change the result.</p>
        {#each plans as plan (plan.names.join('|'))}
          <article class="plan-card">
            <h4>{plan.names.slice(0, 2).join(' + ')}</h4>
            <p>Reserves · {plan.names.slice(2).join(' + ')}</p>
            <ul>
              {#each plan.matchups as matchup (matchup.to)}
                <li>
                  {matchup.from} vs {matchup.to} · Speed {matchup.speed} vs {matchup.targetSpeed}
                  {#if matchup.damage} · {matchup.damage.move} {matchup.damage.min}–{matchup.damage.max}%{/if}
                  {#if matchup.incoming} · receives {matchup.incoming.min}–{matchup.incoming.max}% from {matchup.incoming.move}{/if}
                </li>
              {/each}
            </ul>
            <button class="btn small" type="button" onclick={() => onChoose(plan.names)}>Use this four</button>
          </article>
        {:else}
          <p class="help">Select at least one recognized opposing form to compare plans.</p>
        {/each}
      {:else}
        <p class="help">Link the opponent to a drafted roster in Match Prep or enter their preview here before comparing plans.</p>
      {/if}
    </details>
  {/if}
</section>

<style>
  .notebook-prep, form, fieldset { display: grid; gap: .5rem; min-width: 0; }
  .prep-heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; }
  .prep-heading h3 { margin: 0; }
  textarea, input, select { width: 100%; min-width: 0; box-sizing: border-box; }
  label { display: block; }
  .prep-choices, .threat-grid { display: flex; flex-wrap: wrap; gap: .4rem; margin-block: .4rem; }
  .prep-choices button[aria-pressed=true] { border-color: var(--sel); color: var(--sel); background: var(--surface-selected); }
  .threat-grid > fieldset { flex: 1 1 15rem; }
  .prep-errors { color: var(--warn, var(--text)); }
  summary { cursor: pointer; font-weight: 650; padding-block: .4rem; }
  .plan-card { border: 1px solid var(--line2); margin-block: .5rem; padding: .7rem; overflow-wrap: anywhere; }
  .plan-card h4, .plan-card p { margin: 0; }
</style>
