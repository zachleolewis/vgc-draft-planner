<script lang="ts">
  import { onDestroy } from 'svelte';
  import { store } from '../lib/state.svelte.ts';
  import { readSpritePalette, typeAccent } from '../lib/spritePalette.ts';
  import { typesOf } from '../../shared/scoring.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let query = $state('');
  let selection = $state('');
  let busy = $state(false);
  const filtered = $derived(store.catalogRows.filter(row =>
    !query.trim() || [row.n, row.id, row.s].some(value => value?.toLowerCase().includes(query.toLowerCase().trim()))
  ).slice().sort((a,b) => a.n.localeCompare(b.n)));
  const chosen = $derived(filtered.find(row => row.id === selection) ?? filtered[0]);
  const saved = $derived(store.uiPrefs.spriteTheme);
  const activeName = $derived(store.catalogRows.find(row => row.id === saved?.formId)?.n);
  let request = 0;
  onDestroy(() => { request++; });

  async function apply() {
    const row = chosen;
    if (!row || busy) return;
    const own = ++request;
    busy = true;
    const found = await readSpritePalette(store.sprites[row.id] || (row.img ? store.assetBaseUrl + row.img : ''));
    if (own !== request) return;
    const [first, second] = typesOf(row);
    store.setSpriteTheme({
      formId: row.id,
      source: found ? 'sprite' : 'type',
      ...(found ?? { color: typeAccent(first), secondary: typeAccent(second ?? first) }),
    });
    busy = false;
  }
</script>

<div class="sprite-theme">
  <div class="title"><strong>Pokémon palette</strong><span class="muted">Colors from the sprite.</span></div>
  <div class="controls">
    <label>Find Pokémon <input type="search" bind:value={query} placeholder="e.g. Heatran" /></label>
    <label>Pokémon form
      <select value={chosen?.id ?? ''} disabled={!filtered.length || busy}
        onchange={(event) => { selection = event.currentTarget.value; }}>
        {#if !filtered.length}<option value="">No matches</option>{/if}
        {#each filtered as row (row.id)}<option value={row.id}>{row.n}</option>{/each}
      </select>
    </label>
    {#if chosen}<SpriteIcon row={chosen} compact />{/if}
    <button type="button" class="btn small" disabled={!chosen || busy} onclick={apply}>{busy ? 'Reading colors…' : 'Apply Pokémon theme'}</button>
  </div>
  <div role="status" class="muted">
    {#if saved && store.uiPrefs.theme === 'pokemon'}
      {activeName ?? saved.formId} · {saved.source === 'sprite' ? 'Sprite colors' : 'Type colors (sprite unavailable)'}
      <span class="swatch" style:background-color={saved.color} aria-hidden="true"></span>
      <span class="swatch" style:background-color={saved.secondary} aria-hidden="true"></span>
    {/if}
  </div>
</div>

<style>
  .sprite-theme { margin-block-start: .8rem; min-width: 0; }
  .title { display: flex; flex-wrap: wrap; gap: .25rem .55rem; }
  .controls { display: flex; flex-wrap: wrap; align-items: end; gap: .45rem .65rem; margin-block: .45rem; }
  label { display: grid; flex: 1 1 10rem; min-width: 0; gap: .2rem; }
  input, select { width: 100%; min-width: 0; box-sizing: border-box; }
  button { max-width: 100%; }
  .swatch { display: inline-block; block-size: .8em; inline-size: .8em; border: 1px solid var(--line2); }
</style>
