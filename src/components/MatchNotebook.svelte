<script lang="ts">
  import { store } from '../lib/state.svelte.ts';
  import { linkedMatchCoach, matchDateText, scheduledMatchOrder } from '../lib/matchSchedule.ts';
  import { blankNotebook, completeSeries, factsForPrep, notebookKey, readNotebook, validPicks,
    type NotebookData, type NotebookGame } from '../lib/matchNotebook.ts';
  import MatchNotebookPrep from './MatchNotebookPrep.svelte';
  import MatchTurnLog from './MatchTurnLog.svelte';
  import MatchSpeedReview from './MatchSpeedReview.svelte';

  let { onOpenSchedule, initialFixtureId = '' }: { onOpenSchedule: () => void; initialFixtureId?: string } = $props();
  let selected = $state<string | null>(null);
  let notebook = $state.raw<NotebookData>(blankNotebook());
  let error = $state('');
  let saved = $state(false);
  let loadedKey = $state('');
  let storedRaw: string | null = null;
  let readOk = $state(false);
  let previewText = $state('');

  const schedule = $derived([...store.draftState.schedule].sort(scheduledMatchOrder));
  const fixture = $derived(schedule.find(m => m.id === (selected ?? initialFixtureId)) ?? schedule.find(m => !m.played) ?? schedule[0]);
  const storageId = $derived(fixture ? notebookKey(store.activeLeagueId, fixture.id) : '');
  const opponent = $derived(fixture ? linkedMatchCoach(fixture, store.draftState.coaches, store.userCoach?.id) : undefined);
  const opponentIds = $derived(fixture?.rosters?.opponent ?? (opponent ? store.rosters[opponent.id] ?? [] : []));
  const opponentRoster = $derived(opponentIds.map(id => store.dataById.get(id)?.n ?? id));
  const latest = $derived(notebook.games.at(-1));
  const started = $derived(!!latest && !latest.outcome);
  const complete = $derived(completeSeries(notebook.games));
  const facts = $derived(factsForPrep(notebook.games));

  function load(key: string) {
    readOk = false;
    error = '';
    saved = false;
    loadedKey = key;
    notebook = blankNotebook();
    previewText = '';
    if (!key) return;
    try {
      storedRaw = localStorage.getItem(key);
      const restored = readNotebook(storedRaw);
      notebook = restored;
      previewText = restored.opponentPreview.join(', ');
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
    persist({ ...notebook, games: [...notebook.games, { picked: notebook.picked,
      leads: ['', '', left, right], turn: 1, events: [], outcome: null }] });
  }

  function updateGame(game: NotebookGame) {
    return started && persist({ ...notebook, games: [...notebook.games.slice(0, -1), game] });
  }
</script>

<section class="notebook">
  <header>
    <h2>Match Notebook</h2>
    <p>Plan your four, log each game, and review the opponent’s reveals.</p>
  </header>
  <div class="fixture-controls">
    {#if schedule.length}
      <label>Fixture
        <select value={fixture?.id} onchange={event => selected = event.currentTarget.value}>
          {#each schedule as match (match.id)}
            <option value={match.id}>Week {match.week} · {match.opponentName}</option>
          {/each}
        </select>
      </label>
    {/if}
    <button type="button" class="btn" onclick={onOpenSchedule}>{schedule.length ? 'Open schedule' : 'Add a fixture'}</button>
  </div>
  {#if error}
    <p role="alert">{error}</p>
    {#if !readOk || error.includes('another tab')}
      <button type="button" class="btn" onclick={() => load(storageId)}>Reload notebook</button>
    {/if}
  {/if}
  {#if fixture && loadedKey === storageId && readOk}
    <div class="fixture-controls metadata">
      <p>{matchDateText(fixture)}</p>
      <label>Week deadline
        <input type="date" value={notebook.deadline} onchange={event => persist({ ...notebook, deadline: event.currentTarget.value })} />
      </label>
      <span role="status">{saved ? 'Saved in this browser' : ''}</span>
    </div>
    {#if notebook.games.length}
      <div class="series" aria-label="Series games">
        {#each notebook.games as game, i (i)}
          <p><strong>Game {i + 1} · {game.outcome ?? 'In progress'}</strong><br />{game.picked.join(' / ')}</p>
        {/each}
      </div>
    {/if}
    {#if started && latest}
      {#key storageId + ':' + notebook.games.length}
        <MatchTurnLog game={latest} number={notebook.games.length} teamPaste={notebook.teamPaste}
          opponentOptions={notebook.opponentPreview.length ? notebook.opponentPreview : opponentRoster}
          onChange={updateGame} />
      {/key}
    {:else}
      {#if facts.length}
        <details open><summary>Opponent reveals</summary>
          <ul>{#each facts as fact (fact)}<li>{fact}</li>{/each}</ul>
        </details>
      {/if}
      {#if notebook.games.length}<MatchSpeedReview teamPaste={notebook.teamPaste} opponentNames={notebook.opponentPreview.length ? notebook.opponentPreview : opponentRoster} />{/if}
      {#if complete}
        <h3>Series complete</h3>
        {#each notebook.games as game, index (index)}
          <details>
            <summary>Game {index + 1} · {game.events.length} events</summary>
            <ol>
              {#each game.events as entry (entry.id)}
                <li>T{entry.turn} · {[entry.actor, entry.kind, entry.value, entry.target, entry.detail].filter(Boolean).join(' · ')}</li>
              {/each}
            </ol>
          </details>
        {/each}
      {:else}
        {#key storageId}
          <form class="fixture-controls" onsubmit={savePreview}>
            <label>Opponent’s confirmed six
              <input bind:value={previewText} maxlength="650" placeholder="Six names, separated by commas" disabled={notebook.games.length > 0} />
            </label>
            <button type="submit" class="btn" disabled={notebook.games.length > 0}>Save preview</button>
          </form>
          <MatchNotebookPrep teamPaste={notebook.teamPaste} beforeLock={!notebook.games.length}
            {opponentRoster} opponentPreview={notebook.opponentPreview} observations={facts} picked={notebook.picked}
            onLock={lockTeam} onChoose={setPicks} />
        {/key}
        <button type="button" class="btn" disabled={!validPicks(notebook.picked, notebook.names)} onclick={start}>
          Start Game {notebook.games.length + 1}
        </button>
      {/if}
    {/if}
  {:else if !fixture}
    <p>Create a fixture in Match Prep to open its notebook. A confirmed start time is optional.</p>
  {/if}
</section>

<style>
  .notebook { margin-inline: auto; max-width: 75rem; padding: var(--sp-3); display: grid; gap: var(--sp-3); }
  header h2, header p, .metadata p { margin: 0; }
  header p { margin-top: var(--sp-1); }
  .fixture-controls, .series { display: flex; flex-wrap: wrap; align-items: end; gap: var(--sp-2); }
  label { display: grid; gap: .25rem; max-width: 100%; }
  select, input { min-height: 2.5rem; max-width: 100%; }
  .series p { margin: 0; padding: var(--sp-2); border: 1px solid var(--line); }
  details { padding: var(--sp-2); border: 1px solid var(--line); }
  [role=alert] { color: var(--danger, var(--text)); }
</style>
