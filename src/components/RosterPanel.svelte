<script lang="ts">
  import { store } from '../lib/state.svelte.ts';

  const budgetStatus = $derived(store.userCoach ? store.budgetStatusFor(store.userCoach.id) : 'recorded');
  const slots = $derived(Array.from({ length: store.pickCount }, (_, i) => i));
</script>

<div id="rosterList">
  {#if budgetStatus === 'estimated'}
    <p class="help">Spend estimated: a past free agent uses the earliest available catalog price.</p>
  {:else if budgetStatus === 'unknown'}
    <p class="help">Budget unavailable: a past pick’s price is unknown, not zero.</p>
  {/if}
  {#each slots as i (i)}
    {@const id = store.userRoster[i]}
    {@const row = id ? store.dataById.get(id) : undefined}
    <div class="roster-slot">
      <span class="slot-no">{i + 1}</span>
      <span class="slot-name">
        {#if row}
          {row.n}
        {:else if id}
          {id} <small class="muted">Not in current catalog</small>
        {:else}
          <span class="muted">Empty</span>
        {/if}
      </span>
      <span class="slot-cost">{id && store.rosterCostFor(id) != null ? `${store.rosterCostFor(id)} pts` : '—'}</span>
      {#if store.draftState.mode === 'pre-draft' && id}
        <button
          type="button"
          class="btn small"
          data-plan-remove={id}
          aria-label="Remove {row?.n ?? id} from plan"
          onclick={() => store.removeFromPlan(id)}
        >
          ×
        </button>
      {/if}
    </div>
  {/each}
</div>
