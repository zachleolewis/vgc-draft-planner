<script lang="ts">
  import { onDestroy } from 'svelte';
  import { store } from '../lib/state.svelte.ts';
  import { readSpritePalette, typeAccent } from '../lib/spritePalette.ts';
  import { typesOf } from '../../shared/scoring.ts';
  import PokemonSearch from './PokemonSearch.svelte';
  import SpriteIcon from './SpriteIcon.svelte';

  let selection = $state('');
  let busy = $state(false);
  const forms = $derived(store.catalogRows.slice().sort((a,b) => a.n.localeCompare(b.n)));
  const chosen = $derived(forms.find(row => row.id === selection));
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
    <div class="palette-picker">
      <PokemonSearch rows={forms} label="Pokémon form" placeholder="e.g. Heatran" selectedId={selection}
        onpick={id => { selection = id; }} onedit={() => { selection = ''; }}
        disabled={busy} focusOnMount={false} showCost={false} />
    </div>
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
  .palette-picker { flex: 1 1 14rem; min-width: 0; }
  button { max-width: 100%; }
  .swatch { display: inline-block; block-size: .8em; inline-size: .8em; border: 1px solid var(--line2); }
</style>
