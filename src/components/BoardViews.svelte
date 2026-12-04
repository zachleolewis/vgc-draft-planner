<script lang="ts">
  import { tick } from 'svelte';
  import {
    VIEW_NAME_LIMIT, makeBoardViews, sameViewFilters,
    type BoardView, type ViewEdit, type ViewRef,
  } from '../lib/boardViews.ts';
  import { BUILTIN_VIEW_DEFS, VIEW_KEYS, isViewKey, type ViewKey } from '../lib/boardViewPreferences.ts';
  import { store } from '../lib/state.svelte.ts';

  let dialog: HTMLDialogElement | undefined = $state();
  let choiceControl: HTMLSelectElement | undefined = $state();
  let nameControl: HTMLInputElement | undefined = $state();
  let lastApplied = $state<ViewRef | null>(null);
  let choice = $state<ViewRef | ''>('');
  let editMode = $state<'create' | 'rename' | 'update' | 'delete' | 'hide' | null>(null);
  let name = $state('');
  let message = $state('');
  let error = $state('');

  const prefs = $derived(store.viewPreferences);
  const entries = $derived(makeBoardViews(store.savedViews, prefs.hiddenBuiltins));
  const hiddenPresets = $derived(BUILTIN_VIEW_DEFS.filter(view => prefs.hiddenBuiltins.includes(view.id)));
  const filters = $derived(store.draftState.filters);
  const selected = $derived(entries.find(view => view.ref === choice));
  const selectedKeys = $derived(selected ? VIEW_KEYS.filter(key => prefs.shortcuts[key] === selected.ref) : []);
  const previous = $derived(entries.find(view => view.ref === lastApplied));
  const matched = $derived(
    previous && sameViewFilters(previous.filters, filters) ? previous
      : entries.find(view => sameViewFilters(view.filters, filters))
  );
  const summary = $derived(matched?.name ?? (previous ? `${previous.name} · modified` : 'Custom filters'));

  function apply(view: BoardView) {
    store.replaceBoardFilters(view.filters);
    lastApplied = view.ref;
    choice = view.ref;
    editMode = null;
    error = '';
    message = `Applied ${view.name}.`;
  }

  function onShortcut(event: KeyboardEvent) {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !isViewKey(event.key)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]') ||
        document.getElementById('workspace-panel-board')?.hidden || document.querySelector('dialog[open]')) return;
    const ref = prefs.shortcuts[event.key];
    const view = entries.find(entry => entry.ref === ref);
    if (!view) return;
    event.preventDefault();
    apply(view);
  }

  function assignKey(key: ViewKey, ref: string) {
    const persisted = store.assignViewShortcut(key, ref);
    const target = entries.find(view => view.ref === ref);
    message = !persisted ? 'Session only: browser storage unavailable.'
      : target ? `Key ${key} now opens ${target.name}.` : `Key ${key} unassigned.`;
  }

  function restorePreset(ref: ViewRef, name: string) {
    const persisted = store.setBuiltinViewHidden(ref, false);
    message = persisted ? `Restored ${name}. It can be assigned a shortcut again.`
      : 'Session only: browser storage unavailable.';
    if (!choice) choice = ref;
    void tick().then(() => choiceControl?.focus());
  }

  function open() {
    choice = matched?.ref ?? previous?.ref ?? '';
    editMode = null;
    error = '';
    message = '';
    dialog?.showModal();
    choiceControl?.focus();
  }

  function setChoice() {
    editMode = null;
    error = '';
    message = '';
  }

  async function startEdit(mode: NonNullable<typeof editMode>) {
    editMode = mode;
    name = mode === 'rename' ? selected?.name || '' : '';
    error = '';
    message = '';
    await tick();
    if (mode === 'create' || mode === 'rename') {
      nameControl?.focus();
      if (mode === 'rename') nameControl?.select();
    } else dialog?.querySelector<HTMLElement>('.view-edit button')?.focus();
  }

  async function cancelEdit() {
    editMode = null;
    error = '';
    await tick();
    choiceControl?.focus();
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const old = selected;
    if (editMode === 'hide' && old?.builtin) {
      const persisted = store.setBuiltinViewHidden(old.ref, true);
      if (lastApplied === old.ref) lastApplied = null;
      choice = '';
      editMode = null;
      message = persisted ? `Hid ${old.name}. Current board unchanged.` : 'Session only: browser storage unavailable.';
      void tick().then(() => choiceControl?.focus());
      return;
    }
    let edit: ViewEdit;
    if (editMode === 'create') edit = { type: 'create', name, filters };
    else if (!old || old.builtin || editMode == null) return;
    else if (editMode === 'rename') edit = { type: 'rename', name: old.name, nextName: name };
    else if (editMode === 'update') edit = { type: 'update', name: old.name, filters };
    else edit = { type: 'delete', name: old.name };

    const result = store.changeBoardView(edit);
    if ('error' in result) {
      error = result.error;
      nameControl?.focus();
      return;
    }
    const ref = result.name == null ? '' : `saved:${result.name}` as const;
    if (edit.type === 'create' || edit.type === 'update') {
      lastApplied = ref || null;
    } else if (old?.ref === lastApplied) {
      lastApplied = ref || null;
    }
    choice = ref;
    editMode = null;
    error = '';
    message = result.persisted
      ? edit.type === 'delete' ? 'Deleted view. Current board unchanged.' : `Saved ${result.name}.`
      : 'Session only: browser storage unavailable.';
    void tick().then(() => choiceControl?.focus());
  }

  const grouped = $derived([
    { label: 'Built-in views', entries: entries.filter(view => view.builtin) },
    { label: 'Your views', entries: entries.filter(view => !view.builtin) },
  ]);
</script>

<svelte:window onkeydown={onShortcut} />

<div class="views-trigger">
  <button id="boardViewsBtn" type="button" class="btn small" aria-haspopup="dialog" onclick={open}>
    Views <span class="muted">· {summary}</span>
  </button>
</div>

<dialog bind:this={dialog} class="board-views-dialog" aria-labelledby="board-views-title" onclose={() => { editMode = null; }}>
  <div class="dialog-head">
    <h3 id="board-views-title">Draft board views</h3>
    <button type="button" class="btn small" onclick={() => dialog?.close()}>Close</button>
  </div>
  <div class="dialog-body views-body">
    <p class="muted">Views change Board search, filters, and sort only.</p>
    <p class="current-view">Current board: <strong>{summary}</strong></p>
    <section class="view-library" aria-label="View library">
      <h4>View library</h4>
      <label for="savedViewSelect">Choose a view</label>
      <div class="view-actions select-row">
        <select id="savedViewSelect" bind:this={choiceControl} bind:value={choice} onchange={setChoice}>
          <option value="">Select a view</option>
          {#each grouped as group (group.label)}
            {#if group.entries.length}
              <optgroup label={group.label}>
                {#each group.entries as view (view.ref)}
                  <option value={view.ref}>{view.name}</option>
                {/each}
              </optgroup>
            {/if}
          {/each}
        </select>
        <button type="button" class="btn small primary" disabled={!selected} onclick={() => { if (selected) apply(selected); }}>
          Apply view
        </button>
      </div>
      {#if selected}
        <p class="muted view-description">{selected.description}</p>
        <p class="muted">{selectedKeys.length ? 'Assigned keys: ' + selectedKeys.join(', ') : 'No shortcut assigned.'}</p>
      {/if}
      <div class="view-actions">
        <button id="saveViewBtn" type="button" class="btn small" onclick={() => startEdit('create')}>Save current as new</button>
        {#if selected?.builtin}
          <button type="button" class="btn small" onclick={() => startEdit('hide')}>Hide preset</button>
        {:else if selected}
          <button type="button" class="btn small" disabled={sameViewFilters(selected.filters, filters)} onclick={() => startEdit('update')}>Update from current</button>
          <button type="button" class="btn small" onclick={() => startEdit('rename')}>Rename</button>
          <button type="button" class="btn small" onclick={() => startEdit('delete')}>Delete</button>
        {/if}
      </div>

      {#if editMode}
        <form class="view-edit" onsubmit={save}>
          {#if editMode === 'create' || editMode === 'rename'}
            <label for="board-view-name">View name</label>
            <input id="board-view-name" bind:this={nameControl} bind:value={name} class="input"
              required maxlength={VIEW_NAME_LIMIT} autocomplete="off" />
          {:else if editMode === 'update'}
            <p>Replace the saved filters in <strong>{selected?.name}</strong> with the current board filters?</p>
          {:else}
            <p>{editMode === 'hide' ? 'Hide' : 'Delete'} <strong>{selected?.name}</strong>? Your current board filters won't change.</p>
            {#if selectedKeys.length}
              <p class="muted">This clears {selectedKeys.length === 1 ? 'key' : 'keys'} {selectedKeys.join(', ')}.</p>
            {/if}
          {/if}
          <div class="view-actions">
            <button type="button" class="btn small" onclick={cancelEdit}>Cancel</button>
            <button type="submit" class="btn small {editMode === 'delete' ? 'danger' : 'primary'}">
              {editMode === 'create' ? 'Save view' : editMode === 'rename' ? 'Save name' : editMode === 'update' ? 'Update view' : editMode === 'hide' ? 'Hide view' : 'Delete view'}
            </button>
          </div>
        </form>
      {/if}
      {#if hiddenPresets.length}
        <details class="hidden-presets">
          <summary>Hidden presets ({hiddenPresets.length})</summary>
          {#each hiddenPresets as view (view.id)}
            <button type="button" class="btn small" onclick={() => restorePreset(`builtin:${view.id}`, view.name)}>Restore {view.name}</button>
          {/each}
        </details>
      {/if}
      {#if error}<p role="alert" class="view-error">{error}</p>{/if}
    </section>

    <section class="view-workspace" aria-labelledby="view-shortcuts-title">
      <h4 id="view-shortcuts-title">Number shortcuts</h4>
      <p class="muted">Assign number keys to views. Unassigned frees a key. Board only, outside text fields.</p>
      <div class="shortcut-keys">
        {#each VIEW_KEYS as key (key)}
          <label class="shortcut-key">
            <kbd aria-hidden="true">{key}</kbd>
            <select aria-label={'Shortcut ' + key} value={prefs.shortcuts[key] ?? ''}
              onchange={event => assignKey(key, event.currentTarget.value)}>
              <option value="">Unassigned</option>
              {#each grouped as group (group.label)}
                {#if group.entries.length}
                  <optgroup label={group.label}>
                    {#each group.entries as view (view.ref)}
                      <option value={view.ref}>{view.name}</option>
                    {/each}
                  </optgroup>
                {/if}
              {/each}
            </select>
          </label>
        {/each}
      </div>
    </section>
    <p class="view-message muted" role="status">{message}</p>
  </div>
</dialog>

<style>
  .views-trigger { flex: 0 1 auto; min-width: 0; max-width: 100%; }
  .views-trigger #boardViewsBtn { min-height: 33px; max-width: 100%; text-align: left; white-space: normal; overflow-wrap: anywhere; }
  .board-views-dialog { --dialog-width: 64rem; }
  .views-body, .view-edit, .view-library, .view-workspace { display: grid; gap: 0.65rem; align-content: start; min-width: 0; }
  .view-library, .view-workspace { border: 1px solid var(--line2); padding: 12px; background: var(--panel2); }
  @media (min-width: 720px) {
    .views-body { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
    .views-body > p { grid-column: 1 / -1; }
  }
  .views-body p, .view-edit p, .dialog-head h3 { margin: 0; overflow-wrap: anywhere; }
  .view-actions { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .select-row select { flex: 1 1 13rem; min-width: 0; max-width: 100%; }
  .view-edit { margin-top: 0.3rem; padding: 0.65rem; border: 1px solid var(--line); }
  .view-edit input { width: 100%; min-width: 0; }
  .view-error { color: var(--warn); }
  .view-message:empty { display: none; }
  .views-body h4 { margin: 0; color: var(--sel); }
  .shortcut-keys { display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); }
  .shortcut-key { display: flex; align-items: center; min-width: 0; gap: 7px; }
  .shortcut-key kbd { flex: 0 0 1.6rem; padding: 4px; text-align: center; color: var(--sel); border: 1px solid var(--line2); }
  .shortcut-key select { flex: 1; min-width: 0; min-height: 33px; max-width: 100%; }
  .hidden-presets summary { cursor: pointer; }
  .hidden-presets button { margin-top: 5px; white-space: normal; text-align: left; }
</style>
