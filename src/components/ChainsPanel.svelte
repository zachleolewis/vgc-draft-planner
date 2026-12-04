<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { evaluateChain } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';

  import RoleScope from './RoleScope.svelte';
  import { collectRoleGroups, scopedRoles } from '../lib/roleScope.ts';

  let roleGroupFilter = $state('');
  let roleQuery = $state('');

  let dragItem = $state<{ role: string; id: string } | null>(null);

  const takenSet = $derived(
    store.draftState.mode === 'pre-draft' ? store.planIds : store.pickedIds
  );

  const budgetLeft = $derived(
    store.userCoach ? store.pointCap - store.spentFor(store.userCoach.id) : store.pointCap
  );

  const activeRoles = $derived(
    store.defaultRoles.filter(
      r => (store.draftState.roleChains?.[r]?.length || 0) > 0 || store.draftState.roleNeeds?.[r]
    )
  );
  const archivedCount = $derived(Object.entries(store.draftState.roleChains).filter(([role, ids]) => !store.defaultRoles.includes(role) && ids.length).length);
  const roleGroups = $derived(collectRoleGroups(activeRoles));
  const visibleRoles = $derived(scopedRoles(roleGroups, roleGroupFilter, roleQuery));
</script>

<div id="chainsList">
  {#if archivedCount}<p class="muted">{archivedCount} outdated {archivedCount === 1 ? 'chain is' : 'chains are'} retained in the plan backup.</p>{/if}
  <RoleScope roles={activeRoles} groups={roleGroups} bind:group={roleGroupFilter} bind:query={roleQuery} />
  {#if roleQuery && !visibleRoles.length}<p class="muted">No chains or needed roles match your search.</p>{/if}
  {#each visibleRoles as role (role)}
    {@const items = evaluateChain(role, store.draftState.roleChains, store.dataById, takenSet, budgetLeft)}
    <div class="chain-group">
      <div class="chain-head">
        <strong>{roleLabel(role)}</strong>
        <span class="muted">{items.length} deep</span>
      </div>
      {#if items.length}
        {#each items as it (it.id)}
          <div
            class="chain-item"
            class:taken={it.taken}
            class:over-budget={!it.taken && it.overBudget}
            draggable="true"
            role="listitem"
            data-chain-drag="{role}|{it.id}"
            ondragstart={(e) => {
              dragItem = { role, id: it.id };
              e.dataTransfer?.setData('text/plain', `${role}|${it.id}`);
            }}
            ondragover={(e) => {
              if (dragItem && dragItem.role === role) e.preventDefault();
            }}
            ondrop={(e) => {
              e.preventDefault();
              if (dragItem && dragItem.role === role && dragItem.id !== it.id) {
                store.reorderChain(role, dragItem.id, it.id);
              }
              dragItem = null;
            }}
            ondragend={() => {
              dragItem = null;
            }}
          >
            <span class="muted">{it.slot}</span>
            <button
              type="button"
              class="btn small chain-name"
              data-select={it.id}
              onclick={() => store.selectMon(it.id)}
            >
              {it.name}
            </button>
            <span class="muted">
              {it.cost ?? '—'}p{it.delta ? ` (${it.delta > 0 ? `+${it.delta}` : it.delta})` : ''}
            </span>
            <button
              type="button"
              class="btn small"
              data-chain-up="{role}|{it.id}"
              aria-label="Promote"
              onclick={() => store.moveInChain(role, it.id, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              class="btn small"
              data-chain-down="{role}|{it.id}"
              aria-label="Demote"
              onclick={() => store.moveInChain(role, it.id, 1)}
            >
              ↓
            </button>
            <button
              type="button"
              class="btn small"
              data-chain-del="{role}|{it.id}"
              aria-label="Remove"
              onclick={() => store.removeFromChain(role, it.id)}
            >
              ×
            </button>
          </div>
        {/each}
      {:else}
        <div class="muted">No backups set.</div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .chain-group {
    border-bottom: 1px dashed var(--line);
    padding: 5px 0;
  }
  .chain-head {
    display: flex;
    justify-content: space-between;
  }
  .chain-item {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 2px 0;
  }
  .chain-item.taken {
    text-decoration: line-through;
    color: var(--bad);
  }
  .chain-item.over-budget {
    color: var(--warn);
  }
  .chain-name {
    border: 0;
    padding: 0;
    background: transparent;
    text-align: left;
  }
</style>
