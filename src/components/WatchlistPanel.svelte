<script lang="ts">
  import type { CompactRow } from '../../shared/types.ts';
  import { store } from '../lib/state.svelte.ts';

  const watchRows = $derived(
    store.draftState.watchlist
      .map(id => store.dataById.get(id))
      .filter((r): r is CompactRow => Boolean(r))
  );
</script>

<div id="watchList">
  {#if watchRows.length}
    {#each watchRows as r (r.id)}
      <div class="queue-item">
        <button
          type="button"
          class="queue-name btn small link-btn"
          data-select={r.id}
          onclick={() => store.selectMon(r.id)}
        >
          {r.n}
        </button>
        <span class="queue-score">{r.c != null ? `${r.c} pts` : '—'}</span>
        <button
          type="button"
          class="btn small"
          data-unwatch={r.id}
          onclick={() => store.toggleWatch(r.id)}
        >
          Remove
        </button>
      </div>
    {/each}
  {:else}
    <div class="empty">Watch a Pokémon on the Board to add it.</div>
  {/if}
</div>

<style>
  .queue-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
    border-bottom: 1px dashed var(--line);
  }
  .queue-name {
    flex: 1;
    min-width: 0;
  }
  .queue-score {
    color: var(--muted);
    white-space: nowrap;
  }
  .link-btn {
    border: 0;
    background: transparent;
    padding: 0;
    text-align: left;
  }
</style>
