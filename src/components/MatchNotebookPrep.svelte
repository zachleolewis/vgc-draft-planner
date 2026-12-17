<script lang="ts">
  import ChoiceField from './ChoiceField.svelte';
  import SpriteIcon from './SpriteIcon.svelte';
  import ItemChip from './ItemChip.svelte';
  import TypeChip from './TypeChip.svelte';
  import { normWiki } from '../lib/wiki.ts';
  import { fmtMoveAcc } from '../lib/learnsetRows.ts';
  import { store } from '../lib/state.svelte.ts';
  import { defaultThreat, findNotebookSpecies, notebookOptions, parseNotebookTeam, type NotebookSet, type TargetBuild, type Threat } from '../lib/matchNotebookPrep.ts';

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

  const statNames = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };

  function statLine(set: NotebookSet) {
    return Object.entries(statNames).flatMap(([id, label]) => {
      const value = set.points[id as keyof NotebookSet['points']];
      return value ? [value + ' ' + label] : [];
    }).join(' / ');
  }

  const positions = ['Lead 1', 'Lead 2', 'Reserve 1', 'Reserve 2'];

  function swap(index: number, nextIndex: number) {
    if (nextIndex < 0 || nextIndex >= picked.length) return;
    const lineup = picked.slice();
    [lineup[index], lineup[nextIndex]] = [lineup[nextIndex], lineup[index]];
    onChoose(lineup);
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

{#snippet setDetails(set: NotebookSet)}
  {@const row = findRow(set.name)}
  <span class="set-head">
    {#if row}<SpriteIcon {row} compact />{/if}
    <span class="mon-copy"><strong>{set.name}</strong><small class="set-item">
      {#if set.item}<ItemChip item={set.item} imageOnly /><span>{set.item}</span>{:else}No held item{/if}
    </small></span>
  </span>
  <span class="set-meta">{set.ability ?? 'Ability not specified'} · {set.nature}</span>
  <span class="set-stats">SP: {statLine(set) || 'None assigned'}</span>
  <span class="set-moves" aria-label="Moves">
    {#each set.moves as move (move)}
      {@const info = store.wikiDex?.moves[normWiki(move)]}
      <span class="set-move">
        <strong>{move}</strong>
        {#if info}
          <span class="set-move-kind"><TypeChip typeName={info.t} /><span>{info.c}</span></span>
          <span class="set-move-values" aria-label="Move stats">
            {#if info.bp}<span>{info.bp} BP</span>{/if}
            {#if typeof info.acc === 'number' || info.acc === true}<span>{fmtMoveAcc(info.acc)}{#if typeof info.acc === 'number'} acc{/if}</span>{/if}
            {#if info.pp != null}<span>{info.pp} PP</span>{/if}
            {#if info.pr}<span>{info.pr > 0 ? '+' : ''}{info.pr} priority</span>{/if}
          </span>
        {/if}
      </span>
    {/each}
  </span>
{/snippet}

<section aria-label="Prepare your bring four" class="notebook-prep">
  {#if beforeLock && (!teamPaste || replacing)}
    <form class="prep-import" onsubmit={lock}>
      <h3>{replacing ? 'Update your team' : 'Import your team'}</h3>
      <label for="notebook-team-paste">Your six Champions sets</label>
      <textarea id="notebook-team-paste" rows="5" value={paste} maxlength="12000"
        oninput={event => draft = event.currentTarget.value} placeholder="Paste your six Pokémon sets here"></textarea>
      <p class="help">Paste a Champions team. EV lines are read as Stat Points.</p>
      {#if tried && team.errors.length}
        <ul class="prep-errors" aria-live="polite">{#each team.errors as message, index (index)}<li>{message}</li>{/each}</ul>
      {/if}
      <div class="prep-choices">
        <button class="btn primary" type="submit">Lock six</button>
        {#if replacing}<button class="btn" type="button" onclick={() => { draft = null; tried = false; replacing = false; }}>Cancel</button>{/if}
      </div>
      {#if team.sets.length}
        <div class="team-grid" aria-label="Imported set preview">
          {#each team.sets as set, index (index)}
            <article class="set-preview">{@render setDetails(set)}</article>
          {/each}
        </div>
      {/if}
    </form>
  {/if}
  {#if teamPaste}
    <div class="prep-heading">
      <h3>Choose your four</h3>
      {#if beforeLock && !replacing}<button class="btn small" type="button" onclick={() => replacing = true}>Replace locked six</button>{/if}
    </div>
    <p class="help">Choose two leads and two reserves. Use the arrows to reorder without clearing your four.</p>
    <div class="lineup" aria-label="Your current lineup">
      {#each positions as position, index (position)}
        {@const name = picked[index]}
        {@const row = name ? findRow(name) : undefined}
        <div class="lineup-slot" class:lead={index < 2} class:filled={!!name}>
          <span class="lineup-position">{position}</span>
          <div class="lineup-mon">
            {#if row}<SpriteIcon {row} compact />{/if}
            <strong>{name ?? 'Open slot'}</strong>
          </div>
          {#if name && picked.length > 1}
            <div class="lineup-order">
              <button class="btn small" type="button" disabled={index === 0} aria-label={'Move ' + name + ' earlier'} onclick={() => swap(index, index - 1)}>←</button>
              <button class="btn small" type="button" disabled={index === picked.length - 1} aria-label={'Move ' + name + ' later'} onclick={() => swap(index, index + 1)}>→</button>
            </div>
          {/if}
        </div>
      {/each}
    </div>
    <div class="team-grid" aria-label="Your locked six">
      {#each lockedTeam.sets as set (set.name)}
        {@const index = picked.indexOf(set.name)}
        <button class="team-choice" type="button" aria-pressed={index >= 0} disabled={index < 0 && picked.length === 4}
          aria-label={set.name + (index >= 0 ? ' · ' + positions[index] : '')}
          onclick={() => toggle(set.name)}>
          {@render setDetails(set)}
          {#if index >= 0}<span class="pick-mark">{positions[index]}</span>{/if}
        </button>
      {/each}
    </div>

    <details class="compare-panel" ontoggle={event => optionsOpen = event.currentTarget.open}>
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
        <details class="scenario-editor">
          <summary>Edit assumed opposing sets</summary>
          <p class="help">Recorded reveals seed the scenario first, then available usage data. Adjust transferred items, copied moves and temporary abilities before comparing. Unlisted abilities use the calculator default. Enter comma-separated moves or an item to try a matchup-specific option.</p>
          <div class="threat-grid">
            {#each modes as mode (mode.name)}
              <fieldset>
                <legend>{mode.name}</legend>
                <ChoiceField label="Spread" value={mode.build} onChoose={value => updateThreat(mode.name, { build: value as TargetBuild })}
                  choices={builds.map(build => ({ value: build.id, label: build.label }))} />
                <label>Item <input value={mode.item} oninput={event => updateThreat(mode.name, { item: event.currentTarget.value })} /></label>
                <label>Ability <input value={mode.ability ?? ''} oninput={event => updateThreat(mode.name, { ability: event.currentTarget.value })} /></label>
                <label>Moves <input value={mode.moves.join(', ')} onchange={event => updateThreat(mode.name, { moves: event.currentTarget.value.split(',').map(name => name.trim()).filter(Boolean).slice(0, 4) })} /></label>
              </fieldset>
            {/each}
          </div>
        </details>
        <p class="help">Plans rank neutral-field pressure, incoming damage and Speed at equal priority. The damage ranges assume hits and use the Champions calc. For entries missing from the bundled Champions data, the calc uses the available species, move or item data. Spreads, how the turns play out and support moves can change the result.</p>
        <div class="plan-grid">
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
        </div>
      {:else}
        <p class="help">Link the opponent to a drafted roster in Match Prep or enter their preview here before comparing plans.</p>
      {/if}
    </details>
  {/if}
</section>

<style>
  .notebook-prep, form, fieldset { display: grid; min-width: 0; gap: .65rem; }
  .notebook-prep { border: 1px solid var(--line); background: var(--surface-inset); padding: clamp(.65rem, 2vw, 1.25rem); }
  .prep-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .65rem; }
  h3, .help { margin: 0; }
  textarea, input { width: 100%; min-width: 0; box-sizing: border-box; }
  label { display: block; }
  textarea { resize: vertical; }
  .prep-choices, .threat-grid { display: flex; flex-wrap: wrap; gap: .4rem; margin-block: .4rem; }
  .prep-choices button[aria-pressed=true], .team-choice[aria-pressed=true] { border-color: var(--sel); color: var(--sel); background: var(--surface-selected); }
  .threat-grid > fieldset { flex: 1 1 15rem; }
  .prep-errors { color: var(--warn, var(--text)); }
  .lineup, .team-grid, .plan-grid { display: grid; gap: .5rem; min-width: 0; }
  .lineup { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .lineup-slot { display: grid; gap: .35rem; align-content: start; min-width: 0; padding: .55rem; border: 1px dashed var(--line2); }
  .lineup-slot.filled { border-style: solid; background: var(--surface-highlight); }
  .lineup-slot.lead.filled { border-color: var(--sel); }
  .lineup-position { font-size: .82rem; font-weight: 700; color: var(--muted); }
  .lead .lineup-position { color: var(--sel); }
  .lineup-mon, .lineup-order { display: flex; align-items: center; gap: .35rem; min-width: 0; }
  .lineup-mon strong, .mon-copy { min-width: 0; overflow-wrap: anywhere; }
  .lineup-order button { min-height: 2rem; }
  .plan-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .team-choice { display: flex; gap: .55rem; align-items: center; min-height: 3.5rem; min-width: 0; padding: .5rem;
    font: inherit; color: var(--text); text-align: left; border: 1px solid var(--line2); background: var(--surface-highlight); cursor: pointer; }
  .team-choice:disabled { opacity: .68; cursor: default; }
  .team-choice:hover:not(:disabled) { border-color: var(--sel); }
  .mon-copy { display: grid; gap: .15rem; }
  .mon-copy small { color: var(--muted); }
  .pick-mark { margin-inline-start: auto; }
  .compare-panel { margin-top: .3rem; padding: .45rem .65rem; border: 1px solid var(--line2); min-width: 0; }
  .scenario-editor { margin-block: .65rem; border-block: 1px solid var(--line); }
  summary { cursor: pointer; font-weight: 700; padding-block: .45rem; }
  .plan-grid { margin-top: .65rem; }
  .plan-card { display: flex; flex-direction: column; align-items: flex-start; gap: .45rem; border: 1px solid var(--line2); padding: .65rem; overflow-wrap: anywhere; }
  .plan-card h4, .plan-card p, .plan-card ul { margin: 0; }
  .plan-card ul { padding-left: 1.2rem; }
  .plan-card button { margin-top: auto; }
  @media (max-width: 700px) {
    .lineup { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .plan-grid { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 390px) { .lineup-mon { flex-wrap: wrap; } .team-choice { gap: .3rem; } }
  .team-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, max(15rem, calc((100% - 1rem) / 3))), 1fr)); }
  .team-grid .team-choice, .set-preview { container: notebook-set / inline-size; position: relative; display: grid; align-content: start; justify-items: start; gap: .35rem; min-width: 0; padding: .65rem;
    text-align: start; border: 1px solid var(--line); background: var(--surface-inset); overflow-wrap: anywhere; }
  .team-grid .team-choice:hover:not(:disabled) { border-color: var(--sel); }
  .team-grid .team-choice[aria-pressed="true"] { background: var(--surface-selected); border-color: var(--sel); }
  .set-head { --scout-icon-size: 3rem; display: flex; align-items: center; gap: .65rem; min-width: 0; }
  .set-meta, .set-stats { font-size: .8rem; color: var(--muted); }
  .set-moves { display: grid; width: 100%; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; gap: var(--sp-1, .3rem); padding-top: .3rem; border-top: 1px solid var(--line); font-size: .83rem; }
  .set-item, .set-move-kind, .set-move-values { display: flex; align-items: center; flex-wrap: wrap; gap: .18rem .35rem; min-width: 0; }
  .set-item :global(.item-sprite) { inline-size: 1.25rem; block-size: 1.25rem; object-fit: contain; }
  .set-move { display: grid; align-content: start; grid-template-rows: auto auto 1fr; min-inline-size: 0; min-block-size: 6.75em;
    gap: .24rem; padding: var(--sp-1, .35rem); border: 1px solid var(--line2); background: var(--surface-highlight); }
  .set-move-values { align-content: start; }
  @container notebook-set (max-width: 17rem) {
    .set-move { min-block-size: 8.5em; }
  }
  .set-move-kind, .set-move-values { color: var(--muted); font-size: .78rem; }
  .set-move-kind :global(.tag) { font-size: inherit; white-space: nowrap; }
  .team-grid .pick-mark { margin: 0; font-size: .76rem; }
</style>
