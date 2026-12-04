<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { typesOf } from '../../shared/scoring.ts';
  import type { CompactRow } from '../../shared/types.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';

  interface PickStatus { label?: string; disabled?: boolean }
  interface Props {
    rows: readonly CompactRow[];
    label: string;
    resultsLabel?: string;
    placeholder?: string;
    initialQuery?: string;
    initialId?: string;
    focusOnMount?: boolean;
    compact?: boolean;
    onpick: (id: string) => void;
    status?: (row: CompactRow) => PickStatus;
  }

  let { rows, label, resultsLabel = 'Matching Pokémon', placeholder = 'Search Pokémon',
    initialQuery = '', initialId, focusOnMount = true, compact = false, onpick, status }: Props = $props();
  const uid = $props.id();
  const listId = uid + '-results';
  const rowId = (i: number) => uid + '-result-' + i;

  let query = $state('');
  let open = $state(false);
  let manualIndex = $state<number | null>(null);
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLUListElement>();

  const normalize = (value: string) => value.normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const searchable = $derived(rows.map(row => ({
    row,
    primary: normalize(row.n),
    aliases: normalize([row.n, row.s, row.id].join(' ')),
  })));
  const normalizedQuery = $derived(normalize(query));
  const hits = $derived.by(() => {
    if (!normalizedQuery) return searchable;
    const tokens = normalizedQuery.split(' ');
    return searchable.filter(item => tokens.every(token => item.aliases.includes(token)))
      .sort((a, b) => rank(a.primary) - rank(b.primary) || a.row.n.localeCompare(b.row.n));
  });
  const shown = $derived(hits.slice(0, 20).map(({ row }) => ({ row, info: status?.(row) ?? {} })));
  const active = $derived.by(() => {
    if (manualIndex !== null) return manualIndex;
    if (!normalizedQuery) return -1;
    if (initialId && query === initialQuery) return shown.findIndex(item => item.row.id === initialId && !item.info.disabled);
    return shown.findIndex(item => !item.info.disabled);
  });

  function rank(value: string) {
    if (value === normalizedQuery) return 0;
    if (value.startsWith(normalizedQuery)) return 1;
    if (value.includes(normalizedQuery)) return 2;
    return 3;
  }

  onMount(() => {
    query = initialQuery;
    if (focusOnMount) {
      open = true;
      input?.focus();
    }
  });

  function close() {
    open = false;
    manualIndex = null;
  }

  function choose(index: number) {
    const item = shown[index];
    if (!item || item.info.disabled) return;
    onpick(item.row.id);
    query = '';
    close();
    input?.focus({ preventScroll: true });
    close();
  }

  function reveal(index: number) {
    void tick().then(() => {
      const item = list?.children[index] as HTMLElement | undefined;
      if (!list || !item) return;
      const top = item.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + item.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = top + item.offsetHeight - list.clientHeight;
      }
    });
  }

  function change(event: Event) {
    query = (event.currentTarget as HTMLInputElement).value;
    manualIndex = null;
    open = true;
    if (list) list.scrollTop = 0;
  }

  function onKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (active >= 0) choose(active);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const dir = event.key === 'ArrowDown' ? 1 : -1;
    const current = open ? active : -1;
    open = true;
    let next = current < 0 ? (dir > 0 ? 0 : shown.length - 1) : current + dir;
    while (next >= 0 && next < shown.length && shown[next].info.disabled) next += dir;
    if (next >= 0 && next < shown.length) {
      manualIndex = next;
      reveal(next);
    }
  }
</script>

<div class="df-direct-search" class:df-direct-compact={compact}>
  <label for={uid}>{label}</label>
  <input
    bind:this={input}
    id={uid}
    type="text"
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-activedescendant={open && active >= 0 ? rowId(active) : undefined}
    autocomplete="off"
    spellcheck="false"
    {placeholder}
    value={query}
    oninput={change}
    onfocus={() => { open = true; }}
    onclick={() => { open = true; }}
    onblur={close}
    onkeydown={onKey}
  />
  {#if open}
    <div class="df-direct-pop">
      <ul id={listId} role="listbox" aria-label={resultsLabel} bind:this={list}>
        {#each shown as { row, info }, i (row.id)}
          <li
            id={rowId(i)}
            role="option"
            aria-selected={i === active}
            aria-disabled={info.disabled ? 'true' : undefined}
            tabindex="-1"
            onmousedown={event => event.preventDefault()}
            onclick={() => choose(i)}
            onkeydown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(i); }
            }}
          >
            <SpriteIcon {row} />
            <div class="df-direct-row">
              <div class="df-direct-top"><strong>{row.n}</strong><span>{row.c == null ? 'Unpriced' : row.c + 'p'}</span></div>
              <div class="df-direct-types">{#each typesOf(row) as type (type)}<TypeChip typeName={type} />{/each}</div>
              {#if info.label}<span class="df-direct-note">{info.label}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
      {#if !shown.length}
        <p role="status">No matches. Try a shorter name.</p>
      {:else if hits.length > shown.length}
        <p>Showing {shown.length} of {hits.length}. Keep typing to narrow.</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .df-direct-search { display: grid; gap: 4px; min-width: 0; font-size: .82rem; }
  label { color: var(--muted); }
  input { box-sizing: border-box; min-width: 0; width: 100%; min-height: 38px; padding: 5px 8px; border: 1px solid var(--line2); border-radius: var(--radius); background: var(--surface-inset); color: var(--text); }
  input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .df-direct-pop { min-width: 0; background: var(--panel); border: 1px solid var(--line2); border-radius: var(--radius); }
  ul { position: relative; display: grid; gap: 3px; margin: 0; padding: 3px; list-style: none; max-height: min(28dvh, 245px); overflow-y: auto; overflow-x: hidden; }
  ul:empty { display: none; }
  .df-direct-compact ul { max-height: min(22dvh, 160px); }
  li { display: flex; gap: 8px; align-items: center; min-height: 42px; min-width: 0; padding: 4px 6px; border-radius: var(--radius); border: 1px solid transparent; cursor: pointer; }
  li:hover:not([aria-disabled="true"]) { border-color: var(--line2); }
  li[aria-selected="true"] { background: var(--surface-selected); border-color: var(--sel); }
  li[aria-disabled="true"] { cursor: not-allowed; color: var(--muted); }
  .df-direct-row { display: grid; gap: 2px; min-width: 0; flex: 1 1 auto; }
  .df-direct-search :global(.mon-sprite) { width: 28px; height: 28px; flex: none; }
  .df-direct-search :global(.mon-sprite img) { width: 26px; height: 26px; }
  .df-direct-top { display: flex; justify-content: space-between; gap: 5px; align-items: baseline; min-width: 0; }
  .df-direct-top strong { overflow-wrap: anywhere; }
  .df-direct-top span { white-space: nowrap; color: var(--cost); }
  .df-direct-types { display: flex; gap: 3px; flex-wrap: wrap; }
  .df-direct-types :global(.tag) { font-size: .79rem; padding: 0 3px; }
  .df-direct-note, p { font-size: .74rem; color: var(--muted); margin: 0; overflow-wrap: anywhere; }
  .df-direct-note { color: var(--warn); }
  p { padding: 5px 7px; }
</style>
