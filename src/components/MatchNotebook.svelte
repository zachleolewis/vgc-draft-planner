<script lang="ts">
  import ChoiceField from './ChoiceField.svelte';
  import SpriteIcon from './SpriteIcon.svelte';
  import { tick } from 'svelte';
  import { store } from '../lib/state.svelte.ts';
  import { linkedMatchCoach, matchDateText, scheduledMatchOrder } from '../lib/matchSchedule.ts';
  import { blankNotebook, completeSeries, factsForPrep, notebookKey, readNotebook, validPicks,
    type NotebookData, type NotebookGame } from '../lib/matchNotebook.ts';
  import MatchNotebookPrep from './MatchNotebookPrep.svelte';
  import MatchTurnLog from './MatchTurnLog.svelte';
  import MatchSpeedReview from './MatchSpeedReview.svelte';
  import MatchReplayImport from './MatchReplayImport.svelte';
  import MatchReviewTimeline from './MatchReviewTimeline.svelte';

  let { onOpenSchedule, initialFixtureId = '' }: { onOpenSchedule: () => void; initialFixtureId?: string } = $props();
  let selected = $state<string | null>(null);
  let notebook = $state.raw<NotebookData>(blankNotebook());
  let error = $state('');
  let saved = $state(false);
  let loadedKey = $state('');
  let storedRaw: string | null = null;
  let readOk = $state(false);
  let previewText = $state('');
  let contentStart = $state<HTMLElement>();
  let importNotice = $state('');

  const schedule = $derived([...store.draftState.schedule].sort(scheduledMatchOrder));
  const fixture = $derived(schedule.find(m => m.id === (selected ?? initialFixtureId)) ?? schedule.find(m => !m.played) ?? schedule[0]);
  const storageId = $derived(fixture ? notebookKey(store.activeLeagueId, fixture.id) : '');
  const opponent = $derived(fixture ? linkedMatchCoach(fixture, store.draftState.coaches, store.userCoach?.id) : undefined);
  const opponentIds = $derived(fixture?.rosters?.opponent ?? (opponent ? store.rosters[opponent.id] ?? [] : []));
  const opponentRoster = $derived([...new Set(opponentIds.map(id => store.dataById.get(id)?.n ?? id))]);
  const confirmed = $derived(notebook.opponentPreview.filter(Boolean));
  const opponentOptions = $derived(confirmed.length === 6 ? confirmed : [...new Set([...confirmed, ...opponentRoster])]);
  const previewSlots = [0, 1, 2, 3, 4, 5];
  const latest = $derived(notebook.games.at(-1));
  const started = $derived(!!latest && !latest.outcome);
  const complete = $derived(completeSeries(notebook.games));
  const wins = $derived(notebook.games.filter(game => game.outcome === 'Win').length);
  const losses = $derived(notebook.games.filter(game => game.outcome === 'Loss').length);
  const facts = $derived(factsForPrep(notebook.games));

  function load(key: string) {
    readOk = false;
    error = '';
    saved = false;
    importNotice = '';
    loadedKey = key;
    notebook = blankNotebook();
    previewText = '';
    if (!key) return;
    try {
      storedRaw = localStorage.getItem(key);
      const restored = readNotebook(storedRaw);
      notebook = restored;
      previewText = restored.opponentPreview.filter(Boolean).join(', ');
      readOk = true;
    } catch {
      error = 'Could not open this notebook. Check that browser storage is available.';
    }
  }

  function useFixtureHint(id: string) { selected = id || null; }
  $effect(() => { useFixtureHint(initialFixtureId); });
  $effect(() => { load(storageId); });

  function persist(next: NotebookData) {
    if (!readOk || storageId !== loadedKey) return false;
    try {
      if (localStorage.getItem(storageId) !== storedRaw) {
        error = 'This notebook changed in another tab. Reload its latest copy before editing.';
        saved = false;
        return false;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(storageId, raw);
      storedRaw = raw;
      saved = true;
      error = '';
      notebook = next;
      return true;
    } catch {
      saved = false;
      error = 'Could not save this entry. Check available browser storage and retry.';
      return false;
    }
  }

  function savePreview(event: SubmitEvent) {
    event.preventDefault();
    const entries = previewText.split(/[,\n]+/).map(name => name.trim()).filter(Boolean);
    const unique = new Set(entries.map(name => name.toLowerCase()));
    if (entries.length && (entries.length !== 6 || unique.size !== 6 || entries.some(name => name.length > 100))) {
      error = 'Enter six distinct Pokémon separated by commas, or clear the preview.';
      return;
    }
    persist({ ...notebook, opponentPreview: entries });
  }

  function setOpponentSlot(slot: number, name: string) {
    if (notebook.games.length || (name && !opponentRoster.includes(name))) return;
    const next = previewSlots.map(index => notebook.opponentPreview[index] ?? '');
    if (name && next.some((value, index) => index !== slot && value.toLowerCase() === name.toLowerCase())) return;
    next[slot] = name;
    while (next.length && !next.at(-1)) next.pop();
    persist({ ...notebook, opponentPreview: next });
  }

  function lockTeam(teamPaste: string, names: string[]) {
    if (notebook.games.length || names.length !== 6 || new Set(names).size !== 6 || teamPaste.length > 12000) return;
    persist({ ...notebook, teamPaste, names, picked: [] });
  }

  function setPicks(picked: string[]) {
    if (!started && !complete && picked.length <= 4 && new Set(picked).size === picked.length && picked.every(name => notebook.names.includes(name))) {
      persist({ ...notebook, picked });
    }
  }

  function start() {
    if (started || complete || !validPicks(notebook.picked, notebook.names)) return;
    const [left, right] = notebook.picked;
    if (persist({ ...notebook, games: [...notebook.games, { picked: notebook.picked,
      leads: ['', '', left, right], turn: 0, events: [], outcome: null }] })) focusContent();
  }

  function updateGame(game: NotebookGame) {
    const updated = started && persist({ ...notebook, games: [...notebook.games.slice(0, -1), game] });
    if (updated && game.outcome) focusContent();
    return updated;
  }

  function saveReplayImport({ games, names, opponentPreview }: Pick<NotebookData, 'games' | 'names' | 'opponentPreview'>) {
    if (notebook.games.length || !games.length || games.some(game => !game.outcome)) return false;
    const next = { ...notebook, names, opponentPreview, games, picked: games.at(-1)?.picked ?? [] };
    try {
      readNotebook(JSON.stringify(next));
    } catch {
      error = 'The replay data exceeds the limits of this notebook.';
      return false;
    }
    if (!persist(next)) return false;
    importNotice = `Imported ${games.length} ${games.length === 1 ? 'game' : 'games'} into this fixture.`;
    focusContent();
    return true;
  }

  function focusContent() {
    void tick().then(() => contentStart?.focus());
  }
</script>

<section class="notebook" class:playing={started} aria-labelledby="notebook-title">
  <header class="notebook-header">
    <div>
      <p class="notebook-mode">{started ? 'Live game' : complete ? 'Series review' : notebook.games.length ? 'Between games' : 'Match prep'}</p>
      <h2 id="notebook-title">Match Notebook</h2>
      {#if fixture}<p class="fixture-name">Week {fixture.week} · vs {fixture.opponentName}</p>{/if}
    </div>
    {#if fixture && loadedKey === storageId && readOk}
      <div class="score" aria-label={'Series score, you ' + wins + ', opponent ' + losses}>
        <span>Best of 3</span>
        <div><strong>{wins}</strong><span aria-hidden="true">–</span><strong>{losses}</strong></div>
        <small>You / Opponent</small>
      </div>
    {/if}
  </header>

  {#if started}
    <details class="live-fixtures">
      <summary>Fixture settings <span class="storage-status">{saved ? 'Saved in this browser' : 'Browser-local notebook'}</span></summary>
      {@render fixtureFields()}
    </details>
  {:else}
    {@render fixtureFields()}
  {/if}

  {#if error}
    <div class="notebook-error">
      <p role="alert">{error}</p>
      {#if !readOk || error.includes('another tab')}
        <button type="button" class="btn" onclick={() => load(storageId)}>Reload notebook</button>
      {/if}
    </div>
  {/if}

  {#if fixture && loadedKey === storageId && readOk}
    {#if !started}<ol class="series" aria-label="Series game progression">
      {#each [1, 2, 3] as number (number)}
        {@const game = notebook.games[number - 1]}
        {@const current = !complete && number === notebook.games.length + (started ? 0 : 1)}
        <li aria-current={current ? 'step' : undefined} class:current class:finished={!!game?.outcome}>
          <strong>Game {number}</strong>
          <span>{game?.outcome ?? (game ? 'In progress' : current ? 'Next game' : complete ? 'Not played' : 'Upcoming')}</span>
        </li>
      {/each}
    </ol>{/if}

    <section class="notebook-content" tabindex="-1" bind:this={contentStart} aria-label={started ? 'Live game' : 'Match preparation and review'}>
      {#if started && latest}
        {#key storageId + ':' + notebook.games.length}
          <MatchTurnLog game={latest} number={notebook.games.length} teamPaste={notebook.teamPaste}
            {opponentOptions}
            onChange={updateGame} />
        {/key}
      {:else}
        {#if importNotice}<p class="import-notice" role="status">{importNotice}</p>{/if}
        {#if !notebook.games.length}
          {#key storageId}
            <MatchReplayImport fixtureLabel={'Week ' + fixture.week + ' vs ' + fixture.opponentName}
              hasTeamPaste={!!notebook.teamPaste} onSave={saveReplayImport} />
          {/key}
        {/if}
        {#if complete}<h3 class="review-heading">Series complete</h3>{/if}
        {#if facts.length}
          <details class="review-card" open={!complete}>
            <summary>Opponent reveals</summary>
            <ul class="reveals">{#each facts as fact (fact)}<li>{fact}</li>{/each}</ul>
          </details>
        {/if}
        {#if notebook.games.length}
          <div class="review-tools">
            {#each notebook.games as game, index (index)}
              <details class="review-card">
                <summary>Game {index + 1} · {game.events.length} events</summary>
                <p class="logged-four">{game.picked.length === 4 ? 'Brought' : 'Seen on your field'} {game.picked.join(' / ')}</p>
                <MatchReviewTimeline events={game.events} />
              </details>
            {/each}
            <MatchSpeedReview teamPaste={notebook.teamPaste} opponentNames={opponentOptions} />
          </div>
        {/if}
        {#if !complete}
          {#key storageId}
            <section class="preview-card" aria-labelledby="opponent-preview-heading">
              <header><h3 id="opponent-preview-heading">Opponent preview</h3><span>{confirmed.length} / 6 selected</span></header>
              {#if opponentRoster.length && !notebook.games.length}
                <div class="opponent-slots">
                  {#each previewSlots as index (index)}
                    {@const current = notebook.opponentPreview[index] ?? ''}
                    {@const other = new Set(notebook.opponentPreview.filter((_, slot) => slot !== index).filter(Boolean))}
                    <ChoiceField label={'Slot ' + (index + 1)} value={current} placeholder="Add Pokémon" large icon={opponentSprite}
                      choices={[...(current ? [{ value: '', label: 'Clear slot' }] : []), ...opponentRoster
                        .filter(name => !other.has(name)).map(name => ({ value: name, label: name }))]}
                      onChoose={name => setOpponentSlot(index, name)} />
                  {/each}
                </div>
              {:else if notebook.games.length}
                <ul class="preview-locked">{#each confirmed as name, index (index)}<li>{@render opponentSprite(name)}{name}</li>{:else}<li>No lineup recorded</li>{/each}</ul>
              {:else}
                <p class="storage-status">Link the opponent in Match Prep to pick from their roster.</p>
                <form class="preview-manual" onsubmit={savePreview}>
                  <label>Opponent's confirmed six
                    <input bind:value={previewText} maxlength="650" placeholder="Six names, separated by commas" />
                  </label>
                  <button type="submit" class="btn">Save preview</button>
                </form>
              {/if}
            </section>
            <MatchNotebookPrep teamPaste={notebook.teamPaste} beforeLock={!notebook.games.length}
              {opponentRoster} opponentPreview={confirmed.length === 6 ? confirmed : []} observations={facts} picked={notebook.picked}
              onLock={lockTeam} onChoose={setPicks} />
          {/key}
          <div class="start-row">
            <span>{notebook.names.length ? notebook.picked.length + ' of 4 selected' : 'Import your six to get started.'}</span>
            <button type="button" class="btn primary" disabled={!validPicks(notebook.picked, notebook.names)} onclick={start}>
              Start Game {notebook.games.length + 1}
            </button>
          </div>
        {/if}
      {/if}
    </section>
  {:else if !fixture}
    <div class="notebook-empty">
      <h3>No fixture selected</h3>
      <p>Create a fixture in Match Prep to open its notebook. A confirmed start time is optional.</p>
    </div>
  {/if}
</section>

{#snippet opponentSprite(name: string)}
  {@const row = store.catalogRows.find(row => row.n === name)}
  {#if row}<SpriteIcon {row} compact />{/if}
{/snippet}

{#snippet fixtureFields()}
  <div class="fixture-bar">
    {#if schedule.length}
      <div class="fixture-choice"><ChoiceField label="Fixture" value={fixture?.id} onChoose={id => selected = id}
        choices={schedule.map(match => ({ value: match.id, label: 'Week ' + match.week + ' · ' + match.opponentName }))} /></div>
      {#if fixture && loadedKey === storageId && readOk}
        <label>Week deadline
          <input type="date" value={notebook.deadline} onchange={event => persist({ ...notebook, deadline: event.currentTarget.value })} />
        </label>
      {/if}
    {/if}
    <button type="button" class="btn" onclick={onOpenSchedule}>{schedule.length ? 'Open schedule' : 'Add a fixture'}</button>
    {#if fixture && readOk}
      <div class="fixture-brief">
        <span>{matchDateText(fixture)}</span>
        <span class="storage-status" role="status">{saved ? 'Saved in this browser' : 'Browser-local notebook'}</span>
      </div>
    {/if}
  </div>
{/snippet}

<style>
  .notebook { margin-inline: auto; width: min(100%, 83rem); min-width: 0; padding: clamp(.5rem, 1.5vw, 1.2rem); display: grid; gap: .75rem; }
  .notebook-header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; min-width: 0;
    background: var(--surface-highlight); border: 1px solid var(--line); border-inline-start: 3px solid var(--sel); padding: clamp(.75rem, 2.5vw, 1.4rem); }
  .playing .notebook-header { padding: .5rem .72rem; }
  .playing .notebook-header h2 { font-size: clamp(1.15rem, 2vw, 1.55rem); }
  .playing .score { padding: .26rem .48rem; }
  .live-fixtures { border: 1px solid var(--line); background: var(--surface-inset); }
  .live-fixtures summary { cursor: pointer; padding: .34rem .55rem; }
  .live-fixtures summary span { margin-inline-start: .4rem; }
  .live-fixtures .fixture-bar { border: 0; border-top: 1px solid var(--line); }
  .notebook-header > div { min-width: 0; }
  .notebook-header h2, .notebook-header p, .review-heading, .preview-card h3 { margin: 0; }
  .notebook-header h2 { font-size: clamp(1.3rem, 2.5vw, 2.15rem); overflow-wrap: anywhere; }
  .notebook-mode, .score > span { color: var(--sel); font-size: .8rem; font-weight: 700; }
  .fixture-name { margin-top: .25rem !important; overflow-wrap: anywhere; }
  .score { display: grid; text-align: center; flex: none; gap: .15rem; padding: .45rem .65rem; background: var(--surface-inset); border: 1px solid var(--line2); }
  .score div { display: flex; gap: .45rem; align-items: center; justify-content: center; }
  .score strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; }
  .score small { color: var(--muted); }
  .fixture-bar, .start-row { display: flex; flex-wrap: wrap; align-items: end; gap: .6rem; padding: .65rem; min-width: 0; border: 1px solid var(--line); background: var(--surface-inset); }
  .fixture-choice { flex: 1 1 13rem; }
  .fixture-bar label:nth-child(2) { flex: 1 1 9rem; max-width: 12rem; }
  label { display: grid; gap: .25rem; min-width: 0; max-width: 100%; }
  input { min-height: 2.5rem; width: 100%; min-width: 0; max-width: 100%; }
  .fixture-brief { margin-inline-start: auto; display: grid; gap: .2rem; min-width: 0; overflow-wrap: anywhere; }
  .storage-status { font-size: .82rem; color: var(--muted); }
  .series { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .45rem; }
  .series li { display: flex; flex-wrap: wrap; gap: .3rem .6rem; align-items: baseline; padding: .55rem .65rem;
    min-width: 0; border: 1px solid var(--line); background: var(--surface-inset); }
  .series li.current { border-color: var(--sel); color: var(--sel); background: var(--surface-selected); }
  .series li.finished { border-color: var(--line2); }
  .series li span { overflow-wrap: anywhere; font-size: .82rem; }
  .notebook-content, .review-tools { display: grid; min-width: 0; gap: .65rem; }
  .notebook-content:focus { outline: none; }
  .review-tools { grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); align-items: start; }
  .preview-card { display: grid; gap: .55rem; min-width: 0; padding: .75rem; border: 1px solid var(--line); background: var(--surface-inset); }
  .preview-card header, .preview-manual { display: flex; gap: .55rem; flex-wrap: wrap; justify-content: space-between; align-items: baseline; }
  .preview-card header span { color: var(--muted); font-size: .8rem; }
  .preview-card p { margin: 0; }
  .preview-manual { align-items: end; }
  .preview-manual label { flex: 1 1 15rem; }
  .opponent-slots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr)); gap: .6rem; }
  .preview-locked { display: flex; flex-wrap: wrap; gap: .5rem 1rem; padding: 0; margin: 0; list-style: none; }
  .preview-locked li { display: flex; align-items: center; gap: .35rem; }
  .review-card, .notebook-error, .notebook-empty { min-width: 0; padding: .65rem; border: 1px solid var(--line); background: var(--surface-inset); }
  .review-card summary { cursor: pointer; font-weight: 700; }
  .reveals { padding-left: 1.15rem; margin-bottom: .1rem; display: flex; flex-wrap: wrap; gap: .5rem 1.6rem; }
  .reveals li { overflow-wrap: anywhere; }
  .import-notice { margin: 0; }
  .logged-four { color: var(--muted); }
  .start-row { align-items: center; justify-content: space-between; }
  .notebook-error p, .notebook-empty p { margin: .25rem 0; }
  [role=alert] { color: var(--danger, var(--text)); }
  @media (max-width: 520px) {
    .fixture-brief { margin-inline-start: 0; flex-basis: 100%; }
    .series li { display: grid; }
  }
</style>
