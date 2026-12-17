<script lang="ts">
  import { tick } from 'svelte';
  import { store } from '../lib/state.svelte.ts';
  import { EVENT_KINDS, EVENT_LIMIT, fieldSlots, type MatchEvent, type EventKind,
    type MatchOutcome, type NotebookGame, type FieldSlots } from '../lib/matchNotebook.ts';
  import { parseNotebookTeam } from '../lib/matchNotebookPrep.ts';

  let { game, number, teamPaste, opponentOptions, onChange }: {
    game: NotebookGame;
    number: number;
    teamPaste: string;
    opponentOptions: string[];
    onChange: (game: NotebookGame) => boolean;
  } = $props();

  const slotLabels = ['Opponent left', 'Opponent right', 'Your left', 'Your right'];
  const outcomes: MatchOutcome[] = ['Win', 'Loss', 'Draw'];
  let selectedSlot = $state(0);
  let draft = $state<MatchEvent | null>(null);
  let replaceIndex = $state<number | null>(null);
  let insertIndex = $state<number | null>(null);
  let valueInput = $state<HTMLInputElement>();
  let addingLead = $state<number | null>(null);
  let lead = $state('');
  let leadError = $state('');
  let finishOpen = $state(false);

  const active = $derived(fieldSlots(game));
  const lastHP = $derived(active.map(name => name ? game.events.findLast(event => event.kind === 'HP' && event.actor === name)?.value : undefined));
  const ownSets = $derived(parseNotebookTeam(teamPaste).sets);
  const ownMoves = $derived(ownSets.find(set => set.name === draft?.actor)?.moves ?? []);
  const moveDex = $derived(Object.values(store.wikiDex?.moves ?? {}));
  const wikiMove = $derived(draft?.kind === 'Move' ? moveDex.find(move => move.n.toLowerCase() === draft?.value.trim().toLowerCase()) : undefined);
  const seenMoves = $derived(game.events.filter(event => event.kind === 'Move' && event.actor && event.actor === draft?.actor).map(event => event.value));
  const quickMoves = $derived([...new Set([...ownMoves, ...seenMoves])]);
  const suggestions = $derived.by(() => {
    if (!draft) return [];
    if (draft.kind === 'Move') {
      const term = draft.value.trim().toLowerCase();
      return term ? [...new Set([...quickMoves, ...moveDex.map(move => move.n)])]
        .filter(name => name.toLowerCase().includes(term))
        .sort((a, b) => Number(b.toLowerCase().startsWith(term)) - Number(a.toLowerCase().startsWith(term)))
        .slice(0, 12) : quickMoves;
    }
    if (draft.kind === 'Switch') return draft.slot !== null && draft.slot < 2 ? opponentOptions : game.picked;
    if (draft.kind === 'Ability') return Object.values(store.wikiDex?.abilities ?? {}).map(ability => ability.n);
    if (draft.kind === 'Item') return Object.values(store.wikiDex?.items ?? {}).map(item => item.n);
    return [];
  });

  async function edit(kind: EventKind, index?: number, existing?: MatchEvent) {
    if (game.events.length >= EVENT_LIMIT && !existing) return;
    addingLead = null;
    replaceIndex = existing && index !== undefined ? index : null;
    insertIndex = !existing && index !== undefined ? index : null;
    const field = index === undefined ? active : fieldSlots(game, index);
    if (existing) selectedSlot = existing.slot ?? selectedSlot;
    const slot = kind === 'Field' || kind === 'Note' ? null : selectedSlot;
    draft = existing ? { ...existing } : {
      id: crypto.randomUUID(), turn: index === undefined ? game.turn : game.events[index].turn,
      kind, slot, actor: slot === null ? '' : field[slot], value: '', target: '', detail: '',
    };
    await tick();
    valueInput?.focus();
  }

  function changeKind(kind: EventKind) {
    if (!draft) return;
    const slot = kind === 'Field' || kind === 'Note' ? null : selectedSlot;
    const index = replaceIndex ?? insertIndex;
    const field = index === null ? active : fieldSlots(game, index);
    draft = { ...draft, kind, slot, actor: slot === null ? '' : field[slot], value: '', target: '', detail: '' };
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!draft) return;
    const { value, target, detail } = draft;
    if (!value.trim() && draft.kind !== 'KO') return;
    const entries = [...game.events];
    const entry = { ...draft, value: value.trim(), target: target.trim(), detail: detail.trim() };
    if (replaceIndex !== null) entries[replaceIndex] = entry;
    else if (insertIndex !== null) entries.splice(insertIndex, 0, entry);
    else entries.push(entry);
    if (onChange({ ...game, events: entries })) draft = null;
  }

  function undo() {
    if (onChange({ ...game, events: game.events.slice(0, -1) })) draft = null;
  }

  function remove(index: number) {
    if (onChange({ ...game, events: game.events.filter((_, i) => i !== index) })) draft = null;
  }

  function setLead(event: SubmitEvent) {
    event.preventDefault();
    if (addingLead === null) return;
    const leads: FieldSlots = [...game.leads];
    const name = lead.trim();
    if (name && leads[1 - addingLead].toLowerCase() === name.toLowerCase()) {
      leadError = 'Choose a different lead for each slot.';
      return;
    }
    leads[addingLead] = name;
    if (onChange({ ...game, leads })) addingLead = null;
  }
</script>

<section class="turn-log" aria-label="Live turn notebook">
  <div class="bar">
    <h3>Game {number} · Turn {game.turn}</h3>
    <button type="button" class="btn" disabled={!game.events.length} onclick={undo}>Undo last entry</button>
    <button type="button" class="btn" disabled={!!draft} onclick={() => onChange({ ...game, turn: game.turn + 1 })}>Next turn</button>
    <button type="button" class="btn" disabled={!!draft} onclick={() => finishOpen = !finishOpen}>Finish game</button>
  </div>
  {#if finishOpen}
    <div class="bar">
      <strong>Record result</strong>
      {#each outcomes as outcome (outcome)}
        <button type="button" class="btn" onclick={() => onChange({ ...game, outcome })}>{outcome}</button>
      {/each}
    </div>
  {/if}
  <div class="field" aria-label="Active slots">
    {#each slotLabels as label, index (label)}
      <div>
        <button type="button" class="btn slot" aria-pressed={selectedSlot === index} onclick={() => {
          selectedSlot = index;
          if (draft && replaceIndex === null) changeKind(draft.kind);
        }}><span>{label}</span><strong>{active[index] || 'Unknown'}</strong>{#if lastHP[index]}<small>Last HP · {lastHP[index]}</small>{/if}</button>
        {#if index < 2}
          <button type="button" class="btn" onclick={() => { addingLead = index; lead = game.leads[index]; leadError = ''; draft = null; }}>Set {label.toLowerCase()} lead</button>
        {/if}
      </div>
    {/each}
  </div>
  {#if addingLead !== null}
    <form class="bar" onsubmit={setLead}>
      <label>{slotLabels[addingLead]} lead <input bind:value={lead} list="notebook-opponent-names" maxlength="100" /></label>
      <datalist id="notebook-opponent-names">
        {#each opponentOptions as name (name)}<option value={name}></option>{/each}
      </datalist>
      {#if leadError}<span role="alert">{leadError}</span>{/if}
      <button type="submit" class="btn">Save lead</button>
      <button type="button" class="btn" onclick={() => addingLead = null}>Cancel</button>
    </form>
  {/if}

  <div class="bar" aria-label="Log an observation">
    {#each EVENT_KINDS as kind (kind)}
      <button type="button" class="btn" disabled={game.events.length >= EVENT_LIMIT && !draft}
        aria-pressed={draft?.kind === kind}
        onclick={() => draft ? changeKind(kind) : void edit(kind)}>{kind}</button>
    {/each}
  </div>
  {#if game.events.length >= EVENT_LIMIT}<p>Event limit reached for this game. Existing entries can still be edited.</p>{/if}

  {#if draft}
    <form class="editor" onsubmit={save}>
      <div class="bar">
        <strong>{replaceIndex !== null ? 'Edit' : insertIndex !== null ? 'Insert' : 'Log'} {draft.kind} · Turn {draft.turn}</strong>
        {#if draft.slot !== null}<span>{slotLabels[draft.slot]} · {draft.actor || 'Unknown'}</span>{/if}
      </div>
      <div class="bar">
        {#if draft.kind !== 'KO'}
          <label>{draft.kind === 'Move' ? 'Move name' : draft.kind === 'Switch' ? 'Incoming Pokémon' : draft.kind === 'HP' ? 'HP observed' : draft.kind}
            <input bind:this={valueInput} bind:value={draft.value} list={suggestions.length ? 'notebook-values' : undefined}
              maxlength={draft.kind === 'Switch' ? 100 : 512} required />
          </label>
          {#if suggestions.length}
            <datalist id="notebook-values">
              {#each suggestions as option (option)}<option value={option}></option>{/each}
            </datalist>
          {/if}
        {/if}
        {#if draft.kind === 'Move'}
          <label>Target(s) <input bind:value={draft.target} list="notebook-targets" maxlength="512" /></label>
          <datalist id="notebook-targets">
            {#each slotLabels as label, index (label)}
              <option value={active[index] ? active[index] + ' (' + label.toLowerCase() + ')' : label}></option>
            {/each}
            <option value="Both opponents"></option>
            <option value="Entire field"></option>
          </datalist>
        {/if}
        <label>Details <input bind:value={draft.detail} maxlength="512" placeholder="Damage, result, or other detail" /></label>
      </div>
      {#if draft.kind === 'Move' && quickMoves.length}
        <div class="bar" aria-label="Known moves">
          {#each quickMoves as move (move)}
            <button type="button" class="btn" onclick={() => { if (draft) draft.value = move; }}>{move}</button>
          {/each}
        </div>
      {/if}
      {#if wikiMove}<p>{wikiMove.t} · {wikiMove.c}{#if wikiMove.bp} · {wikiMove.bp} BP{/if} · {wikiMove.d}</p>{/if}
      <div class="bar">
        <button type="submit" class="btn">Save entry</button>
        <button type="button" class="btn" onclick={() => draft = null}>Cancel</button>
      </div>
    </form>
  {/if}

  <ol class="timeline" aria-label="Game event timeline">
    {#each game.events as entry, index (entry.id)}
      <li>
        <div><strong>Turn {entry.turn}</strong> · {[entry.actor, entry.kind, entry.value, entry.target, entry.detail].filter(Boolean).join(' · ')}</div>
        <div class="bar">
          <button type="button" class="btn" onclick={() => edit(entry.kind, index, entry)}>Edit</button>
          <button type="button" class="btn" disabled={game.events.length >= EVENT_LIMIT} onclick={() => edit('Note', index)}>Insert before</button>
          <button type="button" class="btn" onclick={() => remove(index)}>Remove</button>
        </div>
      </li>
    {/each}
  </ol>
</section>

<style>
  .turn-log { display: grid; gap: var(--sp-2); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
  h3, p, .timeline { margin: 0; }
  .field { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-2); max-width: 48rem; }
  .field > div { display: grid; gap: .25rem; }
  .field button { min-width: 0; min-height: 2.75rem; overflow-wrap: anywhere; }
  .slot { text-align: start; display: grid; align-content: center; gap: .15rem; }
  .slot[aria-pressed=true], .bar [aria-pressed=true] { border-color: var(--sel); color: var(--sel); }
  .editor { display: grid; gap: var(--sp-2); border: 1px solid var(--line); padding: var(--sp-2); }
  .editor label { display: grid; max-width: 100%; }
  input { min-height: 2.5rem; max-width: 100%; }
  .timeline { padding-inline-start: var(--sp-4); }
  .timeline li { border-block-end: 1px solid var(--line); padding-block: var(--sp-2); overflow-wrap: anywhere; }
  .timeline .bar { margin-block-start: .25rem; }
</style>
