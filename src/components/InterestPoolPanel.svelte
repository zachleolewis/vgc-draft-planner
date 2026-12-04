<script lang="ts">
  import type { CompactRow } from '../../shared/types.ts';
  import { POOL_BUCKETS } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';

  interface PoolEntry {
    row: CompactRow;
    bucket: string;
  }

  const entries = $derived.by(() => {
    const out: PoolEntry[] = [];
    for (const [id, bucket] of Object.entries(store.draftState.interestPool || {})) {
      const row = store.dataById.get(id);
      if (row) out.push({ row, bucket });
    }
    return out;
  });

  const grouped = $derived(
    POOL_BUCKETS.map(bucket => ({
      bucket,
      items: entries.filter(e => e.bucket === bucket),
    })).filter(g => g.items.length > 0)
  );
</script>

<div id="interestPoolList">
  {#if !entries.length}
    <div class="empty">Flag picks in the Inspector to track 40–60 candidates.</div>
  {:else}
    {#each grouped as group (group.bucket)}
      <div class="pool-bucket">
        <strong class="pool-bucket-title">{group.bucket} ({group.items.length})</strong>
        <div class="pool-bucket-chips">
          {#each group.items as item (item.row.id)}
            <button
              type="button"
              class="chip-btn"
              data-select={item.row.id}
              onclick={() => store.selectMon(item.row.id)}
            >
              {item.row.n} ({item.row.c ?? '—'})
            </button>
          {/each}
        </div>
      </div>
    {/each}
  {/if}
</div>

<style>
  .pool-bucket {
    margin-bottom: 6px;
  }
  .pool-bucket-title {
    color: var(--cost);
    text-transform: uppercase;
  }
  .pool-bucket-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 3px;
  }
</style>
