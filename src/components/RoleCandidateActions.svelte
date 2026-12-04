<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { tick } from 'svelte';
  import { store } from '../lib/state.svelte.ts';
  import type { RoleProfileEntry } from '../../shared/types.ts';
  import { RARE_ROLE_SHARE, roleEvidenceEntry, roleEvidenceShare } from '../lib/roleEvidenceDisplay.ts';
  import { normWiki } from '../lib/wiki.ts';
  import { roleGroup } from '../lib/rolePreview.ts';

  type Props = {
    id: string;
    name: string;
    roles: string[];
    profile: RoleProfileEntry[];
    onchange: (message: string) => void;
    onlostfocus: () => void;
  };
  let { id, name, roles, profile, onchange, onlostfocus }: Props = $props();
  const uid = $props.id();
  let mode = $state<'view' | 'edit' | 'confirm'>('view');
  let query = $state('');
  let baseline = $state<string[]>([]);
  let checked = $state<string[]>([]);
  let editButton = $state<HTMLButtonElement>();
  let removeButton = $state<HTMLButtonElement>();
  let search = $state<HTMLInputElement>();
  let cancelRemove = $state<HTMLButtonElement>();
  const independentlySaved = $derived(store.draftState.watchlist.includes(id) || Object.hasOwn(store.draftState.interestPool,id));
  const choices = $derived.by(() => {
    const all = [...new Set([...baseline, ...profile.map(entry => entry.role), ...store.defaultRoles, ...Object.keys(store.draftState.roleChains)])];
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const groups = ['Current roles', 'Seen in submitted builds', 'Rare in sample', 'Other matches', 'Other roles'];
    return all.filter(role => terms.every(term => (role + ' ' + roleGroup(role)).toLowerCase().includes(term)))
      .map((role, index) => {
        const entry = roleEvidenceEntry(profile, role);
        const evidence = entry?.evidence;
        const share = roleEvidenceShare(evidence);
        const rank = baseline.includes(role) ? 0
          : evidence?.kind === 'submitted' ? share?.rare ? 2 : 1 : entry ? 3 : 4;
        const namedRole = entry && normWiki(entry.role) !== normWiki(role) ? roleLabel(entry.role) + ': ' : '';
        const note = share ? namedRole + share.count + '/' + share.sample + ' builds · ' + share.percent
          : evidence?.kind === 'submitted' ? 'Submitted builds; count unavailable'
          : evidence?.kind === 'capability' ? 'Capability only'
          : entry ? 'Catalog or custom role'
          : baseline.includes(role) ? 'No set evidence' : '';
        return {role, index, rank, group: groups[rank], note, share};
      })
      .sort((a,b) => a.rank - b.rank || (b.share?.share ?? -1) - (a.share?.share ?? -1) || a.role.localeCompare(b.role));
  });
  async function startEdit() {
    query = '';
    baseline = [...roles];
    checked = [...roles];
    mode = 'edit';
    await tick();
    search?.focus({preventScroll:true});
  }
  async function close(save:boolean) {
    if (save) {
      // Apply only this edit's changes in case another copy of this candidate was edited in the overview.
      const changes = [...roles.filter(role => checked.includes(role) || !baseline.includes(role)),
        ...checked.filter(role => !baseline.includes(role) && !roles.includes(role))];
      store.setSavedCandidateRoles(id, changes);
      onchange(changes.length ? 'Updated roles for ' + name + '.' : independentlySaved
        ? name + ' is now in Watchlist without a role.' : name + ' is no longer shortlisted.');
    }
    mode = 'view';
    await tick();
    if (editButton?.isConnected) editButton.focus({preventScroll:true}); else onlostfocus();
  }
  async function askRemove() {
    mode = 'confirm';
    await tick();
    cancelRemove?.focus({preventScroll:true});
  }
  async function keep() {
    mode = 'view';
    await tick();
    removeButton?.focus({preventScroll:true});
  }
  async function remove() {
    store.removeSavedCandidate(id);
    onchange('Removed ' + name + ' from all saved candidates.');
    await tick();
    onlostfocus();
  }
</script>

{#if mode === 'edit'}
  <section class="membership-editor" id={uid + '-edit'} aria-label={'Role memberships for ' + name}>
    <div class="editor-heading">
      <div><strong>{name}’s roles</strong><p>Keep the roles you want. New entries go last.</p></div>
      <span>{checked.length} selected</span>
    </div>
    <label for={uid + '-query'}>Filter roles</label>
    <input id={uid + '-query'} type="search" class="input" autocomplete="off" placeholder="Type a role name" bind:this={search} bind:value={query} />
    <p class="sample-key">Share of submitted builds. Under {RARE_ROLE_SHARE}% is marked rare.</p>
    <div class="choices">
      {#each choices as choice, i (choice.role)}
        {#if i === 0 || choices[i-1].group !== choice.group}<p class="choice-group">{choice.group}</p>{/if}
        <label class="choice">
          <input type="checkbox" checked={checked.includes(choice.role)}
            aria-labelledby={uid + '-role-' + choice.index}
            aria-describedby={choice.note ? uid + '-evidence-' + choice.index : undefined}
            onchange={event => { checked = event.currentTarget.checked ? [...checked, choice.role] : checked.filter(role => role !== choice.role); }} />
          <span class="choice-content">
            <span id={uid + '-role-' + choice.index}>{roleLabel(choice.role)}</span>
            {#if choice.note}
              <small id={uid + '-evidence-' + choice.index} class:rare={choice.share?.rare}>
                {choice.note}{choice.share?.rare ? ' · Rare in sample' : ''}
              </small>
            {/if}
          </span>
        </label>
      {:else}<p class="none">No matching roles.</p>{/each}
    </div>
    {#if !checked.length}<p class="membership-warning">{independentlySaved
      ? 'No roles? It stays on Watchlist.'
      : 'No roles? It leaves your saved candidates.'}</p>{/if}
  </section>
{:else if mode === 'confirm'}
  <div class="removal" role="group" aria-label={'Confirm removal of ' + name}>
    <strong>Remove {name} from all saved candidates?</strong>
    <p>Clears roles, watch, and interest only. Draft Flow, roster, and Compare stay unchanged.</p>
    <div class="confirm-actions">
      <button type="button" class="btn small" onclick={keep} bind:this={cancelRemove}>Keep candidate</button>
      <button type="button" class="btn small danger" onclick={remove}>Confirm removal</button>
    </div>
  </div>
{/if}
<footer class="candidate-footer">
  {#if mode === 'edit'}
    <button type="button" class="btn small editor-action" aria-label={'Done editing ' + name} onclick={() => close(true)}>Done</button>
    <button type="button" class="btn small" onclick={() => close(false)}>Cancel</button>
  {:else}
    <button type="button" class="btn small editor-action" aria-label={'Edit roles for ' + name} disabled={mode === 'confirm'}
      bind:this={editButton} onclick={startEdit}>Edit roles</button>
    <button type="button" class="remove-link" aria-label={'Remove ' + name + ' from all shortlists'}
      bind:this={removeButton} disabled={mode === 'confirm'} onclick={askRemove}>Remove candidate…</button>
  {/if}
</footer>

<style>
  .candidate-footer, .confirm-actions { display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; }
  .candidate-footer { margin-top:auto; border-top:1px solid var(--line); background:var(--surface-inset); padding:.35rem .7rem; min-width:0; }
  .candidate-footer .editor-action { min-width:6.5em; }
  button, input { max-width:100%; }
  .remove-link { margin-left:auto; cursor:pointer; text-align:right; min-height:28px; padding:0 .15em; color:var(--muted); border:0; background:none; font:inherit; font-size:var(--fs-sm); }
  .remove-link:hover:not(:disabled) { color:var(--text); text-decoration:underline; }
  .membership-editor, .removal { min-width:0; padding:.65rem .8rem; border-top:1px solid var(--line2); background:var(--panel2); }
  .membership-editor label, .choice { display:block; }
  .editor-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:.4rem; flex-wrap:wrap; }
  .editor-heading span, .choice-group { color:var(--accent); }
  .editor-heading p, .removal p { color:var(--muted); margin:.18rem 0 .55rem; }
  .membership-editor .input { width:100%; margin:.25em 0; }
  .choices { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr)); align-content:start; max-height:min(20rem,45dvh); overflow:auto; background:var(--surface-inset); border:1px solid var(--line); scrollbar-gutter:stable; }
  .choices .choice-group, .none { grid-column:1/-1; padding:.3rem .55rem; margin:0; }
  .choice-group { font-weight:bold; background:var(--table-head); }
  .choices .choice { display:flex; gap:.45rem; align-items:center; padding:.25rem .55rem; min-height:30px; cursor:pointer; min-width:0; }
  .sample-key { color:var(--muted); margin:.3em 0; }
  .choice-content { display:grid; min-width:0; gap:.12rem; overflow-wrap:anywhere; }
  .choice-content small { color:var(--muted); }
  .choice-content small.rare { color:var(--warn); }
  .choice:focus-within { outline:2px solid var(--accent); outline-offset:-2px; }
  .choice:hover { background:var(--row-hover); }
  .membership-warning, .danger { color:var(--warn); }
  .membership-warning { margin:.4rem 0 0; }
  .removal { border-inline-start:3px solid var(--warn); }
</style>
