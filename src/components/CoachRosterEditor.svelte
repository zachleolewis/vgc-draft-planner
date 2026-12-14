<script lang="ts">
  import { legal } from '../../shared/scoring.ts';
  import PokemonSearch from './PokemonSearch.svelte';
  import { store } from '../lib/state.svelte.ts';

  let { coachId }: { coachId: string } = $props();
  let action = $state<'add' | 'remove'>('add');
  let addId = $state('');
  let removeId = $state('');
  let position = $state<number | undefined>(undefined);
  const roster = $derived(store.rosters[coachId] ?? []);
  const options = $derived(store.data.filter(row => legal(row) && row.leagueStatus !== 'unpriced' &&
    Number.isSafeInteger(row.c) && row.c! > 0)
    .sort((a,b) => a.n.localeCompare(b.n)));
  const id = $derived(action === 'add' ? addId : removeId);
  const preview = $derived(id ? store.previewRosterEdit(coachId, action, id, position) : null);

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (preview?.ok && store.saveRosterEdit(coachId, action, id, position)) {
      addId = ''; removeId = ''; position = undefined;
    }
  }
</script>

<form class="roster-editor" aria-label="Edit current roster" onsubmit={save}>
  <p class="muted">Edits the roster without changing draft turns.</p>
  <div class="edit-fields">
    <label class="field">Roster action
      <select bind:value={action}>
        <option value="add">Add</option>
        <option value="remove">Remove</option>
      </select>
    </label>
    {#if action === 'add'}
      <label class="field">Pick number (optional)
        <input type="number" min="1" step="1" inputmode="numeric" bind:value={position} aria-describedby="manual-pick-hint" />
        <small id="manual-pick-hint" class="muted">For your records only.</small>
      </label>
      <div class="roster-choice">
        <PokemonSearch rows={options} label="Pokémon to add" selectedId={addId}
          onpick={id => { addId = id; }} onedit={() => { addId = ''; }} focusOnMount={false} />
      </div>
    {:else}
      <label class="field">Pokémon to remove
        <select bind:value={removeId}>
          <option value="">Choose a form</option>
          {#each roster as member (member)}
            <option value={member}>{store.dataById.get(member)?.n ?? member}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  <p class="muted" aria-live="polite">
    {#if preview?.ok === false}{preview.reason}
    {:else if action === 'remove' && !roster.length}This roster is empty.{/if}
  </p>
  <button class="btn small" type="submit" disabled={!preview?.ok}>{action === 'add' ? 'Add to roster' : 'Remove from roster'}</button>
</form>

<style>
  .roster-editor { padding: .5rem; margin-block: .6rem; border: 1px solid var(--line2); }
  .roster-editor p { margin: 0 0 .35rem; }
  .roster-editor p:empty { margin: 0; }
  .edit-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: .4rem; }
  .roster-choice { grid-column: 1 / -1; min-width: 0; }
  .edit-fields label, .edit-fields :is(input, select) { min-inline-size: 0; }
  .edit-fields :is(input, select) { max-inline-size: 100%; }
  .roster-editor button { margin-block-start: .35rem; }
</style>
