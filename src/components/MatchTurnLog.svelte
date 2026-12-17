<script lang="ts">
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { store } from '../lib/state.svelte.ts';
  import { EVENT_KINDS, EVENT_LIMIT, fieldSlots, hpPercent, canMoveMatchEvent, moveMatchEvent, type MatchEvent, type EventKind,
    type MatchOutcome, type NotebookGame, type FieldSlots } from '../lib/matchNotebook.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import ChoiceField from './ChoiceField.svelte';
  import { findNotebookSpecies, parseNotebookTeam } from '../lib/matchNotebookPrep.ts';

  let { game, number, teamPaste, opponentOptions, onChange }: {
    game: NotebookGame;
    number: number;
    teamPaste: string;
    opponentOptions: string[];
    onChange: (game: NotebookGame) => boolean;
  } = $props();

  const slotLabels = ['Opponent left', 'Opponent right', 'Your left', 'Your right'];
  const targetShortcuts = ['Both opponents', 'Entire field'];
  const outcomes: MatchOutcome[] = ['Win', 'Loss', 'Draw'];
  let selectedSlot = $state(2);
  let draft = $state<MatchEvent | null>(null);
  let replaceIndex = $state<number | null>(null);
  let insertIndex = $state<number | null>(null);
  let valueInput = $state<HTMLInputElement>();
  let entryHeading = $state<HTMLElement>();
  let addingLead = $state<number | null>(null);
  let lead = $state('');
  let leadError = $state('');
  let finishOpen = $state(false);

  const opening = $derived(game.turn === 0);
  const active = $derived(fieldSlots(game));
  const openingKinds: EventKind[] = ['Ability', 'Item', 'Field', 'Note'];
  const leadChoices = $derived(addingLead === null ? [] : addingLead < 2 ? [...new Set(opponentOptions)]
    .filter(name => name.toLowerCase() !== game.leads[addingLead === 0 ? 1 : 0].toLowerCase()) : game.picked);
  const lastHP = $derived(active.map(name => name ? game.events.findLast(event => event.kind === 'HP' && event.actor === name)?.value : undefined));
  const ownSets = $derived(parseNotebookTeam(teamPaste).sets);
  const selectedName = $derived(active[selectedSlot]);
  const targetField = $derived((replaceIndex ?? insertIndex) === null ? active : fieldSlots(game, replaceIndex ?? insertIndex ?? 0));
  const moveDex = $derived(Object.values(store.wikiDex?.moves ?? {}));
  const wikiMove = $derived(draft?.kind === 'Move' ? moveDex.find(move => move.n.toLowerCase() === draft?.value.trim().toLowerCase()) : undefined);
  const moveByName = $derived(new Map(moveDex.map(move => [move.n.toLowerCase(), move])));
  const moveChoices = $derived(movesFor(selectedName));
  const quickMoves = $derived(movesFor(draft?.actor ?? ''));
  const bench = $derived(game.picked.filter(name => !active.includes(name)));
  const logGroups = $derived.by(() => {
    const groups = new SvelteMap<number, { entry: MatchEvent; index: number; order: number }[]>();
    game.events.forEach((entry, index) => {
      const group = groups.get(entry.turn) ?? [];
      group.push({ entry, index, order: group.length + 1 });
      groups.set(entry.turn, group);
    });
    return [...groups].sort(([a], [b]) => b - a);
  });

  function movesFor(name: string) {
    if (!name) return [];
    const own = ownSets.find(set => set.name === name)?.moves ?? [];
    const seen = game.events.filter(event => event.kind === 'Move' && event.actor === name).map(event => event.value);
    return [...new Set([...own, ...seen])];
  }

  function spriteFor(name: string) {
    if (!name) return undefined;
    const species = findNotebookSpecies(name);
    return store.catalogRows.find(row => row.n === name || row.id === name || species && row.sd === species.id);
  }
  const suggestions = $derived.by(() => {
    if (!draft) return [];
    if (draft.kind === 'Move') {
      const term = draft.value.trim().toLowerCase();
      return term ? [...new Set([...quickMoves, ...moveDex.map(move => move.n)])]
        .filter(name => name.toLowerCase().includes(term))
        .sort((a, b) => Number(b.toLowerCase().startsWith(term)) - Number(a.toLowerCase().startsWith(term)))
        .slice(0, 12) : quickMoves;
    }
    const own = ownSets.find(set => set.name === draft?.actor);
    const term = draft.value.trim().toLowerCase();
    if (draft.kind === 'Switch') {
      const names = draft.slot !== null && draft.slot < 2 ? opponentOptions : game.picked;
      return names.filter(name => name.toLowerCase().includes(term)).slice(0, 8);
    }
    if (draft.kind === 'Ability' || draft.kind === 'Item') {
      const known = draft.kind === 'Ability' ? own?.ability : own?.item;
      const dex = draft.kind === 'Ability' ? store.wikiDex?.abilities : store.wikiDex?.items;
      if (!term) return known ? [known] : [];
      const names = [known, ...Object.values(dex ?? {}).map(entry => entry.n)]
        .filter((name): name is string => !!name && name.toLowerCase().includes(term));
      return [...new Set(names)].slice(0, 8);
    }
    return [];
  });

  async function edit(kind: EventKind, index?: number, existing?: MatchEvent, value = '') {
    if (game.events.length >= EVENT_LIMIT && !existing) return;
    addingLead = null;
    replaceIndex = existing && index !== undefined ? index : null;
    insertIndex = !existing && index !== undefined ? index : null;
    const field = index === undefined ? active : fieldSlots(game, index);
    if (existing) selectedSlot = existing.slot ?? selectedSlot;
    const slot = kind === 'Field' || kind === 'Note' ? null : selectedSlot;
    draft = existing ? { ...existing } : {
      id: crypto.randomUUID(), turn: index === undefined ? game.turn : game.events[index].turn,
      kind, slot, actor: slot === null ? '' : field[slot], value, target: '', detail: '',
    };
    await tick();
    if (value) entryHeading?.focus({ preventScroll: true });
    else valueInput?.focus();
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

  function selectSlot(index: number) {
    selectedSlot = index;
    addingLead = null;
  }

  function selectTarget(name: string) {
    if (draft?.kind === 'Move') draft.target = name;
  }

  function reorder(index: number, direction: -1 | 1) {
    const events = moveMatchEvent(game.events, index, direction);
    if (events) onChange({ ...game, events });
  }

  function undo() {
    if (onChange({ ...game, events: game.events.slice(0, -1) })) draft = null;
  }

  function remove(index: number) {
    if (onChange({ ...game, events: game.events.filter((_, i) => i !== index) })) draft = null;
  }

  function setLead(value: string) {
    if (addingLead === null) return;
    const leads: FieldSlots = [...game.leads];
    const name = value.trim();
    if (addingLead >= 2 && !game.picked.includes(name)) return;
    if (addingLead < 2 && name && leads[1 - addingLead].toLowerCase() === name.toLowerCase()) {
      leadError = 'Choose a different lead for each slot.';
      return;
    }
    const slot = addingLead;
    const partner = slot === 2 ? 3 : slot === 3 ? 2 : null;
    if (partner !== null && leads[partner] === name) leads[partner] = leads[slot];
    leads[slot] = name;
    // A lineup correction must not reassign a recorded ability or item.
    if (onChange({ ...game, leads })) {
      selectedSlot = addingLead;
      addingLead = null;
    }
  }
</script>

<section class="turn-log" aria-label="Live turn notebook">
  <div class="battle-workspace">
    <section class="battle-panel" aria-label="Battlefield">
      <header class="battle-head">
        <div><p class="eyebrow">Battlefield</p><h3>Game {number} · {opening ? 'Opening' : 'Turn ' + game.turn}</h3></div>
        <div class="inline-actions">
          {#if !opening}<button type="button" class="btn small" disabled={!!draft} onclick={() => finishOpen = !finishOpen} aria-expanded={finishOpen}>Finish game</button>{/if}
          <button type="button" class="btn primary" disabled={!!draft || addingLead !== null}
            onclick={() => onChange({ ...game, turn: game.turn + 1 })}>{opening ? 'Begin Turn 1' : 'Next turn'} <span aria-hidden="true">→</span></button>
        </div>
      </header>
      {#if finishOpen}
        <div class="finish" aria-label="Record result">
          <strong>Game result</strong>
          <div class="inline-actions">
            {#each outcomes as outcome (outcome)}
              <button type="button" class="btn" onclick={() => onChange({ ...game, outcome })}>{outcome}</button>
            {/each}
          </div>
        </div>
      {/if}

      {#if opening}
        <p class="opening-guide">Set the four opening positions from the battle screen. Record ability, item and field messages in the order shown. Continue to Turn 1 when ready, even if a position is unknown.</p>
      {/if}
      <div class="field" aria-label="Active slots">
        <div class="field-lines" aria-hidden="true"></div>
        {#each [[0, 1], [2, 3]] as side, sideIndex (sideIndex)}
          <div class="side" class:own-side={sideIndex === 1}>
            <span class="side-label">{sideIndex === 0 ? 'Opponent' : 'Your side'}</span>
            <div class="positions">
              {#each side as index (index)}
                {@const row = spriteFor(active[index])}
                {@const health = hpPercent(lastHP[index])}
                <div class="position">
                  <button type="button" class="slot" class:selected={selectedSlot === index}
                    disabled={!!draft && draft.kind !== 'Move'}
                    aria-label={slotLabels[index] + ' · ' + (active[index] || 'Unknown')} aria-pressed={selectedSlot === index}
                    onclick={() => { if (draft?.kind === 'Move' && targetField[index]) selectTarget(targetField[index]); else selectSlot(index); }}>
                    <span class="slot-name">{active[index] || 'Unknown'}</span>
                    <span class="slot-position">{index % 2 === 0 ? 'Left' : 'Right'}</span>
                    <span class="sprite-ring">
                      {#if row}<SpriteIcon {row} compact />{:else}<span class="empty-sprite" aria-hidden="true">?</span>{/if}
                    </span>
                    <span class="health-track" class:uncertain={health === null} aria-hidden="true">
                      {#if health !== null}<span class:low={health <= 25} class:mid={health > 25 && health <= 50} style:width={health + '%'}></span>{/if}
                    </span>
                    <span class="health-label">{lastHP[index] ? 'HP ' + lastHP[index] : 'HP unrecorded'}</span>
                  </button>
                  {#if opening || index < 2 && !game.leads[index]}
                    <button type="button" class="lead-link" onclick={() => { addingLead = index; lead = game.leads[index]; leadError = ''; draft = null; }}
                      aria-label={'Set ' + slotLabels[index].toLowerCase() + ' lead'}>{game.leads[index] ? 'Edit lead' : 'Set lead'}</button>
                  {/if}
                </div>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      {#if addingLead !== null}
        <div class="entry lead-entry">
          {#if leadChoices.length}
            <ChoiceField label={slotLabels[addingLead] + ' lead'} value={game.leads[addingLead]} placeholder="Choose Pokémon"
              choices={leadChoices.map(name => ({ value: name, label: name }))} onChoose={setLead} />
          {/if}
          {#if addingLead < 2}
            <form class="lead-manual" onsubmit={event => { event.preventDefault(); setLead(lead); }}>
              <label>{slotLabels[addingLead]} lead <input bind:value={lead} maxlength="100" placeholder="Enter a name or leave unknown" aria-label="Enter lead manually" /></label>
              {#if leadError}<span role="alert">{leadError}</span>{/if}
              <button type="submit" class="btn primary">Save lead</button>
            </form>
          {/if}
          <div class="inline-actions"><button type="button" class="btn" onclick={() => addingLead = null}>Cancel</button></div>
        </div>
      {/if}

      <div class="commands">
        <header class="commands-head">
          <div><p class="eyebrow">Record an action</p><h4>{selectedName || slotLabels[selectedSlot]}</h4></div>
          {#if bench.length}
            <div class="bench"><span>Reserves</span>
              {#each bench as name (name)}
                {@const row = spriteFor(name)}
                <span class="bench-mon">{#if row}<SpriteIcon {row} compact />{/if}{name}</span>
              {/each}
            </div>
          {/if}
        </header>
        {#if opening}
          <p class="help">Choose the Pokémon that activated an ability or item, then log the message.</p>
        {:else if moveChoices.length}
          <div class="move-grid" aria-label={'Moves for ' + selectedName}>
            {#each moveChoices as name (name)}
              {@const move = moveByName.get(name.toLowerCase())}
              <button type="button" class="move-key" disabled={game.events.length >= EVENT_LIMIT}
                aria-pressed={draft?.kind === 'Move' && draft.actor === selectedName && draft.value === name}
                onclick={() => edit('Move', undefined, undefined, name)}>
                <strong>{name}</strong>
                {#if move}<span>{move.t} · {move.c}</span>{/if}
              </button>
            {/each}
          </div>
        {:else}
          <p class="help">Select a Pokémon, then record its move as it happens.</p>
        {/if}

        <div class="action-strip" aria-label="Log an observation">
          {#each (opening || draft?.turn === 0 ? openingKinds : EVENT_KINDS) as kind (kind)}
            <button type="button" class="btn small" disabled={game.events.length >= EVENT_LIMIT && !draft}
              aria-pressed={draft?.kind === kind}
              onclick={() => draft ? changeKind(kind) : void edit(kind)}>{kind}</button>
          {/each}
        </div>

        {#if game.events.length >= EVENT_LIMIT}<p class="help">Event limit reached. Existing entries can still be edited.</p>{/if}
        {#if draft}
          <form class="entry" onsubmit={save}>
            <div class="entry-head">
              <h4 bind:this={entryHeading} tabindex="-1">{replaceIndex !== null ? 'Edit' : insertIndex !== null ? 'Insert' : 'Log'} {draft.kind}</h4>
              <span>{draft.actor || (draft.slot === null ? 'Field' : slotLabels[draft.slot])} · {draft.turn === 0 ? 'Opening' : 'Turn ' + draft.turn}</span>
            </div>
            {#if draft.turn === 0 && draft.slot !== null && replaceIndex !== null}
              <ChoiceField label="Which position?" value={String(draft.slot)}
                choices={slotLabels.map((label, slot) => ({ value: String(slot), label: game.leads[slot] || label }))}
                onChoose={value => { if (draft) { draft.slot = Number(value); draft.actor = game.leads[draft.slot]; } }} />
            {/if}
            {#if draft.kind !== 'KO'}
              <label>{draft.kind === 'Move' ? 'Move name' : draft.kind === 'Switch' ? 'Incoming Pokémon' : draft.kind === 'HP' ? 'HP observed' : draft.kind}
                <input bind:this={valueInput} bind:value={draft.value}
                  maxlength={draft.kind === 'Switch' ? 100 : 512} required />
              </label>
              {#if draft.kind !== 'Move' && suggestions.length && !suggestions.includes(draft.value)}
                <div class="inline-actions" aria-label={'Matching ' + draft.kind.toLowerCase() + ' options'}>
                  {#each suggestions as option (option)}
                    <button type="button" class="btn small" onclick={() => { if (draft) draft.value = option; }}>{option}</button>
                  {/each}
                </div>
              {/if}
            {/if}
            {#if draft.kind === 'Move'}
              {#if !wikiMove && draft.value && suggestions.length}
                <div class="inline-actions" aria-label="Matching moves">
                  {#each suggestions.slice(0, 4) as option (option)}
                    <button type="button" class="btn small" onclick={() => { if (draft) draft.value = option; }}>{option}</button>
                  {/each}
                </div>
              {:else if !draft.value && quickMoves.length}
                <div class="inline-actions" aria-label="Known moves">
                  {#each quickMoves as move (move)}
                    <button type="button" class="btn small" onclick={() => { if (draft) draft.value = move; }}>{move}</button>
                  {/each}
                </div>
              {/if}
              {#if wikiMove}<p class="move-details">{wikiMove.t} · {wikiMove.c}{#if wikiMove.bp} · {wikiMove.bp} BP{/if}{#if wikiMove.d} · {wikiMove.d}{/if}</p>{/if}
              <label>Target(s) <input bind:value={draft.target} maxlength="512" placeholder="Optional" /></label>
              <div class="inline-actions" aria-label="Target choices">
                {#each [...new Set([...targetField.filter(Boolean), ...targetShortcuts])] as name (name)}
                  <button type="button" class="btn small" aria-pressed={draft.target === name} onclick={() => selectTarget(name)}>{name}</button>
                {/each}
              </div>
            {/if}
            <label>Details <input bind:value={draft.detail} maxlength="512" placeholder={draft.kind === 'Move' ? 'Damage, miss, Protect, or other result' : 'Optional'} /></label>
            <div class="inline-actions">
              <button type="submit" class="btn primary">Save entry</button>
              <button type="button" class="btn" onclick={() => draft = null}>Cancel</button>
            </div>
          </form>
        {/if}
      </div>
    </section>

    <aside class="log-panel" aria-label="Turn order">
      <header class="battle-head">
        <div><p class="eyebrow">Observed events</p><h3>Turn order</h3></div>
        <button type="button" class="btn small" disabled={!game.events.length || !!draft} onclick={undo}>Undo last entry</button>
      </header>
      {#if !game.events.length}<p class="log-empty">Record moves in the order they happen. You can move an entry earlier or later within its turn.</p>{/if}
      <ol class="timeline" aria-label="Game event timeline">
        {#each logGroups as [turn, entries] (turn)}
          {#each entries as { entry, index, order } (entry.id)}
            <li class:turn-start={order === 1}>
              {#if order === 1}<p class="turn-divider">{turn === 0 ? 'Opening' : 'Turn ' + turn}</p>{/if}
              <div class="event-row">
                <span class="event-order" aria-hidden="true">{order}</span>
                <div class="event-text">
                  <strong>{entry.actor ? entry.actor + ' · ' : ''}{entry.kind}{entry.value ? ' · ' + entry.value : ''}</strong>
                  {#if entry.target || entry.detail}<p>{[entry.target, entry.detail].filter(Boolean).join(' · ')}</p>{/if}
                </div>
              </div>
              <details class="edit-event">
                <summary>Edit entry</summary>
                <div class="inline-actions">
                  <button type="button" class="btn small" onclick={() => edit(entry.kind, index, entry)}>Edit details</button>
                  <button type="button" class="btn small" disabled={!canMoveMatchEvent(game.events, index, -1) || !!draft} onclick={() => reorder(index, -1)}>Move earlier</button>
                  <button type="button" class="btn small" disabled={!canMoveMatchEvent(game.events, index, 1) || !!draft} onclick={() => reorder(index, 1)}>Move later</button>
                  <button type="button" class="btn small" disabled={game.events.length >= EVENT_LIMIT} onclick={() => edit('Note', index)}>Insert before</button>
                  <button type="button" class="btn small" onclick={() => remove(index)}>Remove</button>
                </div>
              </details>
            </li>
          {/each}
        {/each}
      </ol>
    </aside>
  </div>
</section>
<style>
  .battle-workspace { display: grid; grid-template-columns: minmax(0, 1fr) minmax(16rem, .45fr); gap: 1rem; align-items: start; }
  .battle-panel, .log-panel { min-width: 0; border: 1px solid var(--line2); background: var(--surface-inset); }
  .battle-head, .commands-head, .entry-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .65rem; }
  .battle-head { padding: .75rem .9rem; border-bottom: 1px solid var(--line); background: var(--surface-highlight); }
  h3, h4, p, .timeline { margin: 0; }
  .eyebrow { color: var(--muted); font-size: .73rem; letter-spacing: .08em; text-transform: uppercase; }
  .inline-actions, .action-strip { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
  .opening-guide { padding: .65rem .9rem; line-height: 1.45; color: var(--muted); border-bottom: 1px solid var(--line); }
  .lead-manual { display: grid; gap: .4rem; justify-items: start; }
  .lead-manual label { width: 100%; }
  .finish { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .65rem; padding: .75rem; border-bottom: 1px solid var(--line); }
  .field { position: relative; isolation: isolate; padding: .8rem; display: grid; gap: .7rem; overflow: hidden;
    background: linear-gradient(165deg, color-mix(in srgb, var(--accent) 8%, var(--surface-inset)), var(--surface-inset) 55%, color-mix(in srgb, var(--sel) 11%, var(--surface-inset))); }
  .field-lines { position: absolute; z-index: -1; inset: 45% -8% -20%; transform-origin: center top; transform: perspective(29rem) rotateX(47deg);
    background: linear-gradient(90deg, transparent calc(50% - 1px), var(--line2) 50%, transparent calc(50% + 1px)),
      repeating-linear-gradient(0deg, transparent, transparent 2.25rem, var(--line) 2.3rem, transparent 2.35rem);
    border: 1px solid var(--line2); pointer-events: none; opacity: .7; }
  .side { display: grid; gap: .24rem; }
  .side-label { color: var(--muted); font-size: .73rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  .own-side .side-label { color: var(--sel); }
  .positions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; }
  .position { min-width: 0; display: grid; gap: .18rem; align-content: start; }
  .slot { appearance: none; position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name position" "sprite sprite" "health health" "hp hp";
    align-items: center; width: 100%; padding: .48rem .65rem; min-width: 0; gap: .28rem; border: 1px solid var(--line2);
    background: color-mix(in srgb, var(--surface-highlight) 40%, var(--surface-inset));
    color: var(--text); cursor: pointer; text-align: start; font: inherit; }
  .slot:hover:not(:disabled) { background: var(--surface-highlight); }
  .slot.selected { border-color: var(--sel); background: var(--surface-selected); }
  .slot:focus-visible, .move-key:focus-visible, .lead-link:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .slot:disabled { cursor: default; }
  .slot-name { grid-area: name; font-weight: 750; overflow-wrap: anywhere; line-height: 1.14; }
  .slot-position { grid-area: position; color: var(--muted); font-size: .73rem; }
  .sprite-ring { grid-area: sprite; justify-self: center; align-self: center; display: grid; place-items: center; height: 4.6rem; width: min(100%, 8rem); position: relative; --scout-icon-size: 4.2rem; }
  .sprite-ring :global(.mon-sprite) { background: transparent; border-color: transparent; }
  .sprite-ring::before { content: ''; position: absolute; z-index: 0; inset: auto 3% .1rem; height: 34%; border: 1px solid var(--line2);
    background: var(--surface-inset); border-radius: 50%; opacity: .75; }
  .empty-sprite { z-index: 1; color: var(--muted); font-weight: 700; font-size: 1.85rem; }
  .health-track { grid-area: health; display: block; height: .32rem; background: var(--surface-inset); border: 1px solid var(--line2); }
  .health-track.uncertain { background: repeating-linear-gradient(135deg, var(--surface-inset), var(--surface-inset) 4px, var(--line) 4px, var(--line) 5px); }
  .health-track span { display: block; height: 100%; background: var(--sel); }
  .health-track span.mid { background: var(--warn, #e1aa44); }
  .health-track span.low { background: var(--danger, #e66060); }
  .health-label { grid-area: hp; color: var(--muted); font-size: .76rem; overflow-wrap: anywhere; }
  .lead-link { justify-self: start; min-height: 1.8rem; padding: .15rem .45rem; border: 1px solid transparent; background: transparent; color: var(--text); cursor: pointer; font: inherit; font-size: .78rem; }
  .lead-link:hover { border-color: var(--line2); }
  .commands { display: grid; gap: .65rem; padding: .7rem .9rem .9rem; border-top: 1px solid var(--line2); }
  .commands-head h4 { margin-top: .12rem; font-size: 1.06rem; }
  .bench { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; font-size: .76rem; color: var(--muted); }
  .bench-mon { display: inline-flex; align-items: center; gap: .15rem; min-width: 0; overflow-wrap: anywhere; color: var(--text);
    border: 1px solid var(--line); padding-inline: .25rem; --scout-icon-size: 1.35rem; }
  .move-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .38rem; }
  .move-key { display: grid; align-content: center; gap: .08rem; min-height: 2.75rem; padding: .32rem .55rem; min-width: 0; background: var(--surface-highlight);
    color: var(--text); text-align: start; border: 1px solid var(--line2); cursor: pointer; font: inherit; overflow-wrap: anywhere; }
  .move-key span { font-size: .74rem; color: var(--muted); }
  .move-key:hover:not(:disabled), .move-key[aria-pressed=true], .action-strip [aria-pressed=true], .entry button[aria-pressed=true] { border-color: var(--sel); background: var(--surface-selected); }
  .action-strip .btn, .entry .btn { min-height: 2.35rem; }
  .entry { min-width: 0; display: grid; gap: .54rem; border: 1px solid var(--line2); border-inline-start: 3px solid var(--sel); padding: .66rem; background: var(--surface-highlight); }
  .lead-entry { margin: .7rem .9rem; }
  .entry label { display: grid; gap: .24rem; min-width: 0; }
  .entry input { width: 100%; min-width: 0; box-sizing: border-box; min-height: 2.45rem; }
  .entry-head span, .move-details { font-size: .82rem; color: var(--muted); }
  .log-panel { align-self: start; }
  .log-empty { color: var(--muted); padding: .85rem; }
  .timeline { padding: 0 .75rem; list-style: none; max-height: 42rem; overflow: auto; }
  .timeline li { border-bottom: 1px solid var(--line); padding: .42rem 0; overflow-wrap: anywhere; }
  .timeline li:last-child { border-bottom: 0; }
  .timeline .turn-start { padding-top: .55rem; }
  .turn-divider { font-size: .77rem; font-weight: 700; color: var(--sel); margin-bottom: .38rem; }
  .event-row { display: grid; grid-template-columns: 1.75rem minmax(0, 1fr); align-items: start; gap: .4rem; }
  .event-order { display: grid; place-items: center; color: var(--sel); background: var(--surface-highlight); border: 1px solid var(--line2); min-height: 1.6rem; font-size: .8rem; }
  .event-text strong { font-size: .85rem; line-height: 1.3; }
  .event-text p { font-size: .8rem; color: var(--muted); }
  .edit-event { margin-inline-start: 2.15rem; font-size: .78rem; color: var(--muted); }
  .edit-event summary { cursor: pointer; min-height: 1.65rem; padding: .15rem 0; }
  @media (max-width: 880px) {
    .battle-workspace { grid-template-columns: minmax(0, 1fr); }
    .timeline { max-height: 25rem; }
  }
  @media (max-width: 420px) {
    .battle-head, .commands { padding: .55rem; }
    .field { padding: .45rem; }
    .slot { padding-inline: .33rem; }
    .sprite-ring { height: 3.4rem; --scout-icon-size: 3.1rem; }
    .inline-actions, .action-strip, .positions { gap: .3rem; }
  }
</style>
