<script lang="ts">
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { ids }: { ids: string[] } = $props();
  const roster = $derived(ids.map(id => {
    const row = store.dataById.get(id) ?? null;
    const cost = store.rosterCostFor(id);
    const estimated = cost !== null && store.rosterCostEstimatedFor(id);
    return { id, row, name: row?.n ?? id, cost, estimated };
  }));
</script>

<ul class="coach-roster" aria-label="Roster">
  {#each roster as member (member.id)}
    <li class="roster-member">
      {#if member.row}<SpriteIcon row={member.row} compact lazy />{/if}
      <strong title={member.name}>{member.name}</strong>
      <span class="roster-cost" title={member.cost === null ? 'Acquisition cost unknown' : member.estimated ? 'Estimated acquisition cost' : 'Recorded acquisition cost'}>
        {#if member.cost === null}? pts{:else}{member.estimated ? '≈' : ''}{member.cost} pt{member.cost === 1 ? '' : 's'}{/if}
      </span>
    </li>
  {/each}
</ul>

<style>
  .coach-roster { list-style: none; margin: 0; padding: 0; }
  .roster-member {
    --scout-icon-size: 1.7rem;
    display: grid;
    grid-template-columns: var(--scout-icon-size) minmax(0, 1fr) max-content;
    grid-template-rows: minmax(max(2.3em, var(--scout-icon-size)), auto);
    align-items: center;
    gap: .35rem;
    min-inline-size: 0;
    padding-block: .18rem;
    border-block-end: 1px solid var(--line);
    font-size: var(--fs-sm);
    line-height: 1.15;
  }
  .roster-member:last-child { border-block-end-color: transparent; }
  .roster-member strong {
    grid-column: 2;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    max-block-size: 2.3em;
    overflow: hidden;
    overflow-wrap: anywhere;
    min-inline-size: 0;
  }
  .roster-member strong, .roster-cost { grid-row: 1; }
  .roster-cost {
    grid-column: 3;
    color: var(--cost);
    font-size: var(--fs-xs);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
</style>
