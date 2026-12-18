<script lang="ts">
  import { completeSeries } from '../lib/matchNotebook.ts';
  import { parseMatchReplays, REPLAY_BYTE_LIMIT, REPLAY_FILE_LIMIT } from '../lib/matchReplay.ts';

  type ReplayImport = ReturnType<typeof parseMatchReplays>;

  let { fixtureLabel, hasTeamPaste, onSave }: {
    fixtureLabel: string;
    hasTeamPaste: boolean;
    onSave: (imported: ReplayImport) => boolean;
  } = $props();

  let username = $state('');
  let files = $state<FileList>();
  let preview = $state.raw<ReplayImport | null>(null);
  let error = $state('');
  let reading = $state(false);
  let readVersion = 0;

  function resetPreview() {
    readVersion++;
    reading = false;
    preview = null;
    error = '';
  }

  async function readReplays(event: SubmitEvent) {
    event.preventDefault();
    resetPreview();
    const submittedFiles = Array.from(files ?? []);
    const submittedName = username.trim();
    if (!submittedName || !submittedFiles.length) return;
    if (submittedFiles.length > REPLAY_FILE_LIMIT || submittedFiles.some(file => file.size > REPLAY_BYTE_LIMIT)) {
      error = `Choose up to ${REPLAY_FILE_LIMIT} replay files, each 2 MB or smaller.`;
      return;
    }
    const version = readVersion;
    reading = true;
    try {
      const replays = await Promise.all(submittedFiles.map(async file => ({ name: file.name, text: await file.text() })));
      if (version === readVersion) preview = parseMatchReplays(replays, submittedName);
    } catch (reason) {
      if (version === readVersion) error = reason instanceof Error ? reason.message : 'Could not read these replay files.';
    } finally {
      if (version === readVersion) reading = false;
    }
  }

  function saveReplays() {
    if (preview && !onSave(preview)) error = 'The replay notes were not saved. Check the notebook status above.';
  }
</script>

<details class="replay-import">
  <summary>Import Showdown replays</summary>
  <form onsubmit={readReplays}>
    <p>Choose the downloaded replay files for each game. You can include the best-of-three summary file. Files stay in this browser.</p>
    <div class="import-fields">
      <label>Showdown username
        <input bind:value={username} oninput={resetPreview} type="text" maxlength="40" autocomplete="off" required />
      </label>
      <label>Replay files
        <input bind:files onchange={resetPreview} type="file" accept=".html,.htm,.log,.txt" multiple required />
      </label>
      <button class="btn" type="submit" disabled={reading || !files?.length || !username.trim()}>{reading ? 'Reading replays' : 'Preview import'}</button>
    </div>
  </form>
  {#if error}<p class="import-error" role="alert">{error}</p>{/if}
  {#if preview}
    <section class="import-preview" aria-label="Replay import preview">
      <div class="preview-header">
        <div>
          <strong>{fixtureLabel}</strong>
          <p>Replay opponent: {preview.opponent}</p>
        </div>
        <p class="preview-score">
          <strong>{preview.games.filter(game => game.outcome === 'Win').length}-{preview.games.filter(game => game.outcome === 'Loss').length}</strong>
          <span>You / Opponent</span>
        </p>
      </div>
      <ol class="preview-games">
        {#each preview.games as game, index (preview.replayIds[index] ?? index)}
          <li>
            <strong>Game {index + 1} &middot; {game.outcome} &middot; {game.events.length} events</strong>
            <span>Your leads: {game.leads.slice(2).filter(Boolean).join(' + ') || 'Unknown'}</span>
            <span>Their leads: {game.leads.slice(0, 2).filter(Boolean).join(' + ') || 'Unknown'}</span>
          </li>
        {/each}
      </ol>
      {#if !completeSeries(preview.games)}<p>Some games may be missing. Add any other game files now to include them. Replay import closes once this fixture has saved games.</p>{/if}
      {#if hasTeamPaste}<p>Your existing preparation sets will stay with this fixture. The replays do not verify those sets.</p>{/if}
      <button type="button" class="btn primary" onclick={saveReplays}>Save replay notes</button>
    </section>
  {/if}
</details>

<style>
  .replay-import { min-width: 0; border: 1px solid var(--line); background: var(--surface-inset); padding: .75rem; }
  summary { cursor: pointer; font-weight: 700; }
  form, .import-preview { display: grid; gap: .65rem; margin-top: .65rem; }
  p { margin: 0; }
  .import-fields { display: flex; flex-wrap: wrap; align-items: end; gap: .65rem; }
  label { display: grid; gap: .25rem; flex: 1 1 10rem; min-width: 0; }
  input { min-width: 0; max-width: 100%; }
  .import-preview { padding: .65rem; border: 1px solid var(--line2); background: var(--surface-highlight); }
  .preview-header { display: flex; justify-content: space-between; align-items: start; gap: .65rem; overflow-wrap: anywhere; }
  .preview-score { display: grid; flex: none; text-align: right; }
  .preview-score strong { font-size: 1.2rem; }
  .preview-games { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .4rem; padding: 0; margin: 0; list-style: none; }
  .preview-games li { display: grid; gap: .2rem; padding: .5rem; border: 1px solid var(--line); overflow-wrap: anywhere; }
  .import-preview .btn { justify-self: start; }
  .import-error { margin-top: .65rem; }
</style>
