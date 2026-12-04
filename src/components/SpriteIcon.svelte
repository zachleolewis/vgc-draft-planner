<script lang="ts">
  import type { CompactRow } from '../../shared/types.ts';
  import { TYPE_GLYPHS, typesOf } from '../../shared/scoring.ts';
  import { store } from '../lib/state.svelte.ts';

  interface Props {
    row: CompactRow;
    kind?: 'mon' | 'detail';
    lazy?: boolean;
  }

  let { row, kind = 'mon', lazy = false }: Props = $props();

  const src = $derived(
    store.sprites[row.id] || (row.img ? `${store.assetBaseUrl}${row.img}` : '')
  );
  const t0 = $derived(typesOf(row)[0]);
  const glyph = $derived((t0 && TYPE_GLYPHS[t0]) || '?');
  const txtClass = $derived(t0 ? `ty-txt-${t0.toLowerCase()}` : '');
</script>

<div class="{kind}-sprite" aria-hidden="true">
  {#if src}
    <img {src} alt="" loading={lazy ? 'lazy' : undefined} />
  {:else}
    <span class={txtClass ? `mon-glyph ${txtClass}` : 'mon-glyph'}>{glyph}</span>
  {/if}
</div>
