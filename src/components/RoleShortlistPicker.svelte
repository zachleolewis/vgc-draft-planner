<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { CompactRow, RoleProfileEntry } from '../../shared/types.ts';
  import { roleGroup } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';

  interface Props {
    row: CompactRow;
    profile: RoleProfileEntry[];
    savedRoles: string[];
    onSaved: (roles: string[]) => void;
    onRemoved: (role: string) => void;
  }

  let { row, profile, savedRoles, onSaved, onRemoved }: Props = $props();
  const id = $props.id();
  let open = $state(false);
  let summary: HTMLElement;
  let searchInput = $state<HTMLInputElement>();
  let query = $state('');
  let selected = $state<string[]>([]);
  const pending = $derived(selected.filter(role => !savedRoles.includes(role)));
  const commonRoles = $derived([...new Set(profile.flatMap(({role, evidence}) => {
    if (evidence?.kind !== 'submitted') return [];
    const {count, sample} = evidence;
    return typeof count === 'number' && typeof sample === 'number' && Number.isSafeInteger(count) &&
      Number.isSafeInteger(sample) && count >= 10 && count <= sample && count >= sample / 2 ? [role] : [];
  }))]);
  const unsavedCommon = $derived(commonRoles.filter(role => !savedRoles.includes(role)));
  const watched = $derived(store.draftState.watchlist.includes(row.id));

  function describe(entry?: RoleProfileEntry) {
    if (!entry) return '';
    if (entry.evidence?.kind === 'capability') return 'Legal capability';
    if (entry.evidence?.kind !== 'submitted') return 'Custom rule';
    const { count, sample } = entry.evidence;
    return count != null && sample && count <= sample ? count + '/' + sample + ' builds' : 'Submitted builds';
  }

  const groups = $derived.by(() => {
    const evidence = new Map(profile.map(entry => [entry.role, entry] as const));
    const customs = new Set(store.draftState.roleRules.map(rule => rule.name));
    const all = [...new Set([...evidence.keys(), ...store.defaultRoles, ...Object.keys(store.draftState.roleChains)])];
    const rows = all.map((name, index) => {
      const entry = evidence.get(name);
      const family = customs.has(name) ? 'Custom roles' : roleGroup(name);
      const submitted = entry?.evidence?.kind === 'submitted';
      const rank = submitted ? 0 : entry ? 1 : 2;
      const group = submitted ? 'Seen in submitted builds' : entry ? 'Other role matches' : family;
      return { name, index, family, group, rank, count: entry?.evidence?.count ?? 0, note: describe(entry) };
    }).sort((a,b) => a.rank - b.rank || a.group.localeCompare(b.group) || b.count - a.count || a.name.localeCompare(b.name));
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const result = new SvelteMap<string, typeof rows>();
    for (const role of rows) {
      const text = [role.name, role.family, role.group].join(' ').toLowerCase();
      if (!terms.every(term => text.includes(term))) continue;
      const group = result.get(role.group);
      if (group) group.push(role); else result.set(role.group, [role]);
    }
    return [...result];
  });

  function select(role: string, checked: boolean) {
    selected = checked ? [...selected, role] : selected.filter(value => value !== role);
  }

  function reset() {
    query = '';
    selected = [];
  }

  async function closePicker() {
    open = false;
    reset();
    await tick();
    summary?.focus({preventScroll:true});
  }

  function save() {
    if (!pending.length) return;
    const added = store.saveToRoleShortlists(row.id, pending);
    if (added.length) onSaved(added);
    void closePicker();
  }

  function saveCommon() {
    if (!unsavedCommon.length) return;
    const added = store.saveToRoleShortlists(row.id, unsavedCommon);
    if (!added.length) return;
    selected = selected.filter(role => !added.includes(role));
    onSaved(added);
  }

  async function removeSaved(role: string, index: number) {
    if (!savedRoles.includes(role)) return;
    store.removeFromChain(role, row.id);
    onRemoved(role);
    await tick();
    (document.getElementById(id + '-choice' + index) ?? searchInput)?.focus({preventScroll:true});
  }

  function watch() {
    store.saveToShortlist(row.id);
    onSaved([]);
    void closePicker();
  }
</script>

<details class="role-picker" bind:open ontoggle={event => {if (!event.currentTarget.open) reset();}}>
  <summary bind:this={summary} class="btn small">Save to role lists{savedRoles.length ? ' (' + savedRoles.length + ')' : ''}</summary>
  {#if open}
    <div class="role-picker-body">
      <p>Choose one or more roles for <strong>{row.n}</strong>. Saving to a role turns on Watching.</p>
      {#if commonRoles.length}
        <div class="common-action">
          <button type="button" class="btn small" aria-disabled={!unsavedCommon.length}
            aria-describedby={id + '-common'} onclick={saveCommon}>
            {unsavedCommon.length ? 'Add ' + unsavedCommon.length + (unsavedCommon.length === 1 ? ' common role' : ' common roles') : 'Common roles already saved'}
          </button>
          <small id={id + '-common'}>Each role needs ≥10 submitted builds and ≥50% of the sample.</small>
        </div>
      {/if}
      <label for={id + '-search'}>Find a role list</label>
      <input id={id + '-search'} bind:this={searchInput} class="input" type="search" bind:value={query} placeholder="Role or category" autocomplete="off" />
      <div class="role-choices">
        {#each groups as [group, options] (group)}
          <fieldset>
            <legend>{group}</legend>
            {#each options as role (role.name)}
              {@const saved = savedRoles.includes(role.name)}
              <div class="role-option">
              <label class="role-choice" class:marked={pending.includes(role.name)} class:already={saved}>
                <input id={id + '-choice' + role.index} type="checkbox" aria-label={roleLabel(role.name)}
                  aria-describedby={saved || role.note ? id + '-e' + role.index : undefined}
                  checked={saved || pending.includes(role.name)} disabled={saved}
                  onchange={event => select(role.name, event.currentTarget.checked)} />
                <span>{roleLabel(role.name)}</span>
                {#if saved || role.note}
                  <small id={id + '-e' + role.index}>{saved ? 'Saved' + (role.note ? ' · ' + role.note : '') : role.note}</small>
                {/if}
              </label>
              {#if saved}
                <button class="btn small remove-role" type="button" aria-label={'Remove from '+roleLabel(role.name)+' role list'}
                  title={'Remove from '+roleLabel(role.name)} onclick={()=>removeSaved(role.name,role.index)}><span aria-hidden="true">×</span></button>
              {/if}
              </div>
            {/each}
          </fieldset>
        {:else}
          <p class="no-roles">No matching roles. <button class="link-btn" type="button" onclick={() => query = ''}>Clear search</button></p>
        {/each}
      </div>
      {#if pending.length}
        <div class="selected-roles" aria-label="Selected role lists" role="group">
          {#each pending as role (role)}
            <button type="button" class="selected-role" aria-label={'Remove '+roleLabel(role)+' from this selection'} onclick={() => select(role, false)}>{roleLabel(role)} <span aria-hidden="true">&times;</span></button>
          {/each}
        </div>
      {/if}
      <div class="save-actions">
        <button type="button" class="btn small primary" disabled={!pending.length} onclick={save}>
          {pending.length ? 'Add to ' + pending.length + (pending.length === 1 ? ' role list' : ' role lists') : 'Add to role lists'}
        </button>
        <button class="btn small" type="button" onclick={closePicker}>Cancel</button>
      </div>
      {#if !savedRoles.length && !pending.length && !watched}
        <button class="link-btn watch-only" type="button" onclick={watch}>Watch without a role</button>
      {/if}
    </div>
  {/if}
</details>

<style>
  .role-picker { flex: 1 1 auto; min-width: 0; max-width: 100%; }
  .role-picker[open] { flex-basis: 100%; border: 1px solid var(--line); background: var(--panel2); padding: var(--sp-2); }
  .role-picker summary { width: fit-content; white-space: normal; cursor: pointer; }
  .role-picker-body { display: grid; min-width: 0; gap: var(--sp-2); margin-top: var(--sp-2); color: var(--text); }
  .role-picker-body p { margin: 0; }
  .role-picker-body > label { font-weight: bold; }
  .role-picker-body > input { min-width: 0; width: 100%; }
  .role-choices { min-width: 0; max-height: min(14rem,32dvh); overflow-y: auto; overscroll-behavior: contain; border: 1px solid var(--line); background: var(--surface-inset); }
  fieldset { border: 0; margin: 0; padding: var(--sp-1); min-inline-size: 0; }
  fieldset + fieldset { margin-top: var(--sp-1); }
  legend { max-width: 100%; padding: var(--sp-1); color: var(--muted); font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .04em; overflow-wrap: anywhere; }
  .common-action { display: grid; justify-items: start; gap: 4px; border-bottom: 1px solid var(--line2); padding-bottom: var(--sp-2); }
  .common-action button { border-color: var(--accent); white-space: normal; }
  .common-action button[aria-disabled="true"] { color: var(--muted); border-color: var(--line2); cursor: default; }
  .common-action small { color: var(--muted); font-size: var(--fs-xs); }
  .role-option { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 4px; }
  .remove-role { min-width: 26px; min-height: 26px; margin-inline-end: 2px; }
  .role-choice { min-height: 32px; display: grid; grid-template-columns: auto 1fr; gap: 0 var(--sp-2); align-content: center; padding: 3px var(--sp-1); cursor: pointer; }
  .role-choice:hover, .role-choice:focus-within { background: var(--panel2); }
  .role-choice:focus-within { outline: 1px solid var(--sel); outline-offset: -1px; }
  .role-choice input { align-self: start; margin: .2em 0 0; width: 1em; height: 1em; accent-color: var(--accent); }
  .role-choice span, .role-choice small { min-width: 0; overflow-wrap: anywhere; }
  .role-choice small { grid-column: 2; font-size: var(--fs-xs); color: var(--muted); }
  .role-choice.marked { background: var(--surface-selected); }
  .role-choice.already { cursor: default; }
  .selected-roles { display: flex; flex-wrap: wrap; gap: var(--sp-1); max-height: 5rem; overflow: auto; }
  .selected-role { max-width: 100%; min-height: 26px; text-align: left; overflow-wrap: anywhere; font: inherit; font-size: var(--fs-xs); color: var(--text); background: var(--surface-selected); border: 1px solid var(--line2); cursor: pointer; }
  .save-actions { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
  .save-actions .btn { min-height: 32px; max-width: 100%; white-space: normal; }
  .watch-only { justify-self: start; }
  .no-roles { padding: var(--sp-2); }
</style>
