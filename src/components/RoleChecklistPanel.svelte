<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import type { CompactRow } from '../../shared/types.ts';
  import { typesOf } from '../../shared/scoring.ts';
  import { isMegaForm, megaBase } from '../lib/battleMega.ts';
  import { roleMatches } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';
  import TypeChip from './TypeChip.svelte';

  interface Props {
    section?: 'all' | 'roles' | 'battleSix';
  }

  let { section = 'all' }: Props = $props();

  import RoleScope from './RoleScope.svelte';
  import { collectRoleGroups, scopedRoles } from '../lib/roleScope.ts';

  let roleGroupFilter = $state('');
  let roleQuery = $state('');
  const roleGroups = $derived(collectRoleGroups(store.defaultRoles));
  const visibleRoles = $derived(scopedRoles(roleGroups, roleGroupFilter, roleQuery));

  const sixRows = $derived(
    store.draftState.battleSix
      .map(id => store.dataById.get(id))
      .filter((r): r is CompactRow => Boolean(r))
  );

  // This is a comparison choice, not a modification to the saved six.
  let activationId = $state('');
  const selectedMegas = $derived(sixRows.filter(isMegaForm));
  const activation = $derived(selectedMegas.find(row => row.id === activationId) ?? selectedMegas[0]);
  const lineup = $derived(sixRows.map(row => {
    const inactive = isMegaForm(row) && row.id !== activation?.id;
    return { row, inactive, typing: inactive ? typesOf(megaBase(row, store.dataById)) : typesOf(row) };
  }));

  const roster = $derived(store.userRoster);
  const rosterMons = $derived(
    roster
      .map(id => store.dataById.get(id))
      .filter((r): r is CompactRow => Boolean(r))
  );



  const typeCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    for (const entry of lineup) {
      for (const t of entry.typing) {
        counts[t] = (counts[t] || 0) + 1;
      }
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  });

</script>

{#if section === 'all' || section === 'roles'}
  <div id="roleChecklist">
    <p class="help">Choose roster goals. Plan suggests teammates for missing roles.</p>
    <RoleScope roles={store.defaultRoles} groups={roleGroups} bind:group={roleGroupFilter} bind:query={roleQuery} />
    {#if !visibleRoles.length}<p class="muted">No roles match your search.</p>{/if}
    {#each visibleRoles as role (role)}
      {@const needed = Boolean(store.draftState.roleNeeds?.[role])}
      {@const ok = rosterMons.some((row) => roleMatches(row, role))}
      <label class="role-row">
        <input
          type="checkbox"
          data-role={role}
          checked={needed}
          onchange={e => store.setRoleNeed(role, e.currentTarget.checked)}
        />
        <span>{roleLabel(role)}</span>
        <span class="role-state" class:muted={!needed} class:ok={needed && ok} class:missing={needed && !ok}>
          {!needed ? 'Optional' : ok ? 'Covered' : 'Missing'}
        </span>
      </label>
    {/each}
  </div>
{/if}

{#if section === 'all' || section === 'battleSix'}
  <h3>Choose your battle six</h3>
  <p class="muted">{sixRows.length}/{Math.min(6, roster.length)} selected. Lineup preview only.</p>
  <div id="sixGrid" class="six-grid">
    {#if roster.length}
      {#each roster as id (id)}
        {@const mon = store.dataById.get(id)}
        <button
          type="button"
          class="six-btn"
          class:on={store.draftState.battleSix.includes(id)}
          aria-pressed={store.draftState.battleSix.includes(id)}
          data-six={id}
          onclick={() => store.toggleSix(id)}
        >
          {mon?.n || id}
        </button>
      {/each}
    {:else}
      <div class="empty">Draft Pokémon to build a battle six.</div>
    {/if}
  </div>

  {#if selectedMegas.length > 1}
    <p class="muted">Bring both, Mega Evolve one. The other keeps its stone and shows base typing if known. Its roles aren’t estimated.</p>
    <label class="mega-choice">Mega Evolution for this preview
      <select value={activation?.id} onchange={event => activationId = event.currentTarget.value}>
        {#each selectedMegas as mega (mega.id)}
          <option value={mega.id}>{mega.n}</option>
        {/each}
      </select>
    </label>
  {/if}

  <div id="coverageGrid" class="coverage-grid">
    {#if sixRows.length}
      <RoleScope roles={store.defaultRoles} groups={roleGroups} bind:group={roleGroupFilter} bind:query={roleQuery} />
      <div class="matrix-scroll">
      <table class="cov-matrix" aria-label="Selected lineup role coverage">
        <thead>
          <tr>
            <th scope="col">Role</th>
            {#each lineup as { row: m, inactive, typing } (m.id)}
              {@const t0 = typing[0]}
              <th class={t0 ? `ty-${t0.toLowerCase()}` : ''} scope="col">
                {m.n}{inactive ? ' (stays base)' : ''}
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each visibleRoles as role (role)}
            <tr>
              <th scope="row">{roleLabel(role)}</th>
              {#each lineup as { row: m, inactive, typing } (m.id)}
                {@const has = !inactive && roleMatches(m, role)}
                {@const t0 = typing[0]}
                <td class={has && t0 ? `ty-${t0.toLowerCase()}` : ''} aria-label={inactive ? 'Not estimated' : undefined}>
                  {inactive ? '—' : has ? '✓' : '·'}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      </div>
    {/if}
  </div>

  <div id="coverage" class="coverage">
    {#if typeCounts.length}
      {#each typeCounts as [t, n] (t)}
        <TypeChip typeName={t} />
        <span class="muted">×{n}</span>
      {/each}
    {:else}
      <span class="muted">No type coverage yet.</span>
    {/if}

  </div>
{/if}

<style>
  .mega-choice { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; margin: .5rem 0; }
  .mega-choice select { max-width: 100%; }
  .matrix-scroll { max-width: 100%; overflow-x: auto; }
</style>
