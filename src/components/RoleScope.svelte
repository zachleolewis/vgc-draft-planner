<script lang="ts">
  interface Props {
    roles: readonly string[];
    groups: Map<string, string[]>;
    group: string;
    query: string;
  }
  let { roles, groups, group = $bindable(''), query = $bindable('') }: Props = $props();

  const resolved = $derived(groups.has(group) ? group : groups.keys().next().value ?? '');
</script>

{#if roles.length}
  <div class="role-scope">
    <label>Role group
      <select value={resolved} onchange={e => { group = e.currentTarget.value; query = ''; }}>
        {#each groups as [label, names] (label)}<option value={label}>{label} ({names.length})</option>{/each}
      </select>
    </label>
    <label>Find a role
      <input type="search" placeholder="Search all groups" bind:value={query} />
    </label>
  </div>
{/if}

<style>
  .role-scope { display: flex; flex-wrap: wrap; gap: .5rem; align-items: end; margin-block: .25rem .6rem; }
  label { display: grid; flex: 1 1 9rem; min-width: 0; gap: .2rem; }
  select, input { min-width: 0; max-width: 100%; }
</style>
