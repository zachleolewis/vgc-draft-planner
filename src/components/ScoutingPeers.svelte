<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { SvelteMap } from 'svelte/reactivity';
  import type { CompactRow } from '../../shared/types.ts';
  import { buildPeerReport, PEER_PRICE_WINDOW, type PeerScope } from '../lib/scoutingPeers.ts';
  import { canCompareSubmittedRole, roleGroup, submittedBuildMatch, submittedRoleSources, submittedRoleTeams } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';

  let { row }: { row: CompactRow } = $props();
  let dialog: HTMLDialogElement | undefined = $state();
  let scope = $state<PeerScope>('both');
  let onlyRole = $state('');
  let extraRoles = $state<string[]>([]);
  let submittedOnly = $state(false);
  const required = $derived(onlyRole ? [onlyRole, ...extraRoles] : []);
  const useEvidence = $derived(Boolean(onlyRole) && (submittedOnly || extraRoles.length > 0));
  const ownEvidence = $derived(useEvidence ? submittedBuildMatch(row, required) : null);

  const scopes: Array<{ id: PeerScope; label: string; short: string }> = [
    { id: 'both', label: 'Same role + similar cost', short: 'Role + cost' },
    { id: 'price', label: 'Similar cost', short: 'Similar cost' },
    { id: 'role', label: 'Same role', short: 'Same role' },
    { id: 'all', label: 'All available', short: 'All available' },
  ];
  const report = $derived.by(() => {
    const plan = store.draftState.mode === 'pre-draft';
    const takenIds = plan ? store.planIds : store.allRosteredIds;
    const takenSpecies: ReadonlySet<string> = plan ? store.planSpecies : new Set(
      [...takenIds].map(id => store.dataById.get(id)?.s).filter((species): species is string => Boolean(species))
    );
    return buildPeerReport(row, store.data, store.computed, takenIds, takenSpecies, useEvidence ? required : []);
  });
  const roleOptions = $derived.by(() => {
    const groups = new SvelteMap<string, string[]>();
    for (const role of report.byRole.keys()) {
      const group = roleGroup(role);
      groups.set(group, [...(groups.get(group) ?? []), role]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  });

  const selectedRoleGroup = $derived(
    onlyRole && (scope === 'both' || scope === 'role')
      ? useEvidence ? report.sameBuild[scope] : report.byRole.get(onlyRole)?.[scope]
      : undefined
  );
  const peers = $derived(selectedRoleGroup?.ahead ?? report.ahead[scope]);
  const candidateCount = $derived(selectedRoleGroup?.candidates ?? report.candidates[scope]);
  const missingPrice = $derived((scope === 'both' || scope === 'price') && !report.hasPrice);
  const missingRoles = $derived((scope === 'both' || scope === 'role') && !report.hasRoles);

  function open(which: PeerScope) {
    scope = which;
    onlyRole = '';
    extraRoles = [];
    submittedOnly = false;
    dialog?.showModal();
  }

  export function openForRole(role: string) {
    scope = report.hasPrice ? 'both' : 'role';
    onlyRole = report.byRole.has(role) ? role : '';
    extraRoles = [];
    submittedOnly = Boolean(onlyRole) && canCompareSubmittedRole(row, onlyRole);
    if (!dialog?.open) dialog?.showModal();
  }

  function inspectPeer(id: string) {
    dialog?.close();
    void store.selectMon(id);
  }
</script>

{#each scopes.filter(view => view.id !== 'all') as view (view.id)}
  {@const aheadCount = report.score == null || (!report.hasPrice && view.id !== 'role') ||
    (!report.hasRoles && view.id !== 'price') ? '-' : report.ahead[view.id].length}
  <button
    class="score-stat peer-trigger"
    type="button"
    aria-haspopup="dialog"
    aria-label={`${view.short} ${aheadCount} ranked ahead: ${view.label}`}
    onclick={() => open(view.id)}
  >
    <span class="k">{view.short}</span>
    <span class="v">{aheadCount}</span>
    <span class="sub">Ranked ahead</span>
  </button>
{/each}

<dialog bind:this={dialog} class="peer-dialog" aria-labelledby="peer-title" aria-describedby="peer-method">
  <div class="dialog-head">
    <h3 id="peer-title">Ranked ahead of {row.n}</h3>
    <button type="button" class="btn small" onclick={() => dialog?.close()}>Close</button>
  </div>
  <div class="dialog-body">
    <nav class="peer-scopes" aria-label="Compare against">
      {#each scopes as view (view.id)}
        <button class="btn small" type="button" aria-pressed={scope === view.id}
          onclick={() => { scope = view.id; }}>
          {view.label}
        </button>
      {/each}
    </nav>
    {#if (scope === 'both' || scope === 'role') && report.hasRoles}
      <label class="peer-role-filter">
        Role
        <select bind:value={onlyRole} onchange={(event) => {
          extraRoles = [];
          submittedOnly = canCompareSubmittedRole(row, event.currentTarget.value);
        }}>
          <option value="">All shared roles</option>
          {#each roleOptions as [group, roles] (group)}
            <optgroup label={group}>
              {#each roles as role (role)}<option value={role}>{roleLabel(role)}</option>{/each}
            </optgroup>
          {/each}
        </select>
      </label>
      {#if onlyRole && canCompareSubmittedRole(row, onlyRole)}
        <label class="peer-role-filter">
          <input type="checkbox" bind:checked={submittedOnly} disabled={extraRoles.length > 0} />
          Submitted builds only
        </label>
        <label class="peer-role-filter">
          Require another role
          <select value="" onchange={(event) => {
            const value = event.currentTarget.value;
            if (value && !required.includes(value)) {
              extraRoles = [...extraRoles, value];
              submittedOnly = true;
            }
            event.currentTarget.value = '';
          }}>
            <option value="">Add a role on the same build</option>
            {#each roleOptions as [group, roles] (group)}
              {@const available = roles.filter(role => !required.includes(role) && canCompareSubmittedRole(row, role))}
              {#if available.length}
                <optgroup label={group}>{#each available as role (role)}<option value={role}>{roleLabel(role)}</option>{/each}</optgroup>
              {/if}
            {/each}
          </select>
        </label>
        {#if extraRoles.length}
          <div class="peer-scopes peer-selected" aria-label="Additional required roles">
            {#each extraRoles as role (role)}
              <button class="btn small" type="button" aria-label={'Remove required role ' + roleLabel(role)}
                onclick={() => { extraRoles = extraRoles.filter(value => value !== role); }}>{roleLabel(role)} ×</button>
            {/each}
          </div>
        {/if}
      {/if}
    {/if}
    <p id="peer-method" class="muted">
      Compares Balanced scores for legal, priced, unrostered Pokémon.
      Similar cost means within ±{PEER_PRICE_WINDOW} point; shared-role results may include possible tools unless filtered to submitted builds.
      Displayed ties don’t count. This doesn’t predict picks.
    </p>
    {#if useEvidence && (scope === 'both' || scope === 'role')}
      <p class="muted" aria-live="polite">
        All selected roles must appear on one submitted build.
        {#if ownEvidence?.count}
          {row.n}: {ownEvidence.count}/{ownEvidence.sample} matching submitted builds.
        {:else}
          No submitted build for {row.n} matches these roles together in this sample.
        {/if}
      </p>
      <p class="muted">{submittedRoleTeams} complete sheets across
        {#each submittedRoleSources as source, index (source.url)}{index ? ', ' : ''}<a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>{/each}.
        No match doesn’t rule out the combination.</p>
    {/if}
    {#if report.score == null}
      <p class="muted">No comparable score for {row.n} in the current data.</p>
    {:else if missingPrice || missingRoles}
      <p class="muted">{row.n} has {missingPrice && missingRoles ? 'no draft price or role tags' : missingPrice ? 'no draft price' : 'no role tags'} for this comparison.</p>
    {:else}
      <p class="peer-summary"><strong>{peers.length}</strong> of {candidateCount}
        scored alternatives ahead of {row.n} ({report.score.toFixed(1)}).
      </p>
      {#if peers.length}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users must be able to scroll the comparison table.) -->
        <div class="peer-scroll" role="region" aria-label="Ranked alternatives" tabindex="0">
          <table>
            <thead><tr>
              <th scope="col">Pokémon</th><th scope="col">Cost</th>
              <th scope="col">Score</th><th scope="col">Ahead by</th>
              <th scope="col">{useEvidence && (scope === 'both' || scope === 'role') ? 'Build evidence' : 'Shared roles'}</th>
            </tr></thead>
            <tbody>
              {#each peers as peer (peer.row.id)}
                <tr>
                  <th scope="row"><button type="button" class="btn small" onclick={() => inspectPeer(peer.row.id)}>{peer.row.n}</button></th>
                  <td>{peer.row.c}p</td>
                  <td>{peer.score.toFixed(1)}</td>
                  <td class="peer-gap">+{peer.gap.toFixed(1)}</td>
                  <td>{onlyRole && (scope === 'both' || scope === 'role') ? roleLabel(onlyRole) : peer.sharedRoles.map(roleLabel).join(', ') || '–'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <p class="muted">{candidateCount ? 'No higher-ranked matches.' : 'No scored matches.'}</p>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  .peer-trigger {
    color: inherit;
    cursor: pointer;
    text-align: left;
    font: inherit;
    min-width: 0;
  }
  .peer-trigger span { display: block; }
  .peer-trigger:is(:hover, :focus-visible) { border-color: var(--sel); }
  .peer-dialog { --dialog-width: 72rem; }
  #peer-method { max-width: 80ch; line-height: 1.5; }
  .dialog-head h3 { margin: 0; }
  .peer-scopes { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .peer-selected { margin-top: 0.6rem; }
  .peer-role-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.7rem; }
  .peer-scopes button[aria-pressed='true'] { border-color: var(--sel); color: var(--sel); }
  .peer-scroll { max-height: min(55dvh, 35rem); overflow: auto; }
  .peer-role-filter select { max-width: 100%; min-width: 0; }
  .peer-scroll th:first-child button { white-space: normal; text-align: left; }
  .peer-scroll td { overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; text-align: left; font-size: var(--fs-sm); }
  th, td { padding: clamp(0.35rem, 1vw, 0.75rem); border-bottom: 1px solid var(--line); vertical-align: top; }
  thead th { position: sticky; top: 0; background: var(--panel); }
  td.peer-gap { color: var(--sel); }
</style>
