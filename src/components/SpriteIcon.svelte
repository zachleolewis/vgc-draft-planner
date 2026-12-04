<script lang="ts">
  import type { CompactRow } from '../../shared/types.ts';
  import { TYPE_GLYPHS, typesOf } from '../../shared/scoring.ts';
  import { publicProfile } from '../lib/profile.ts';
  import { store } from '../lib/state.svelte.ts';

  interface Props {
    row: CompactRow;
    kind?: 'mon' | 'detail';
    lazy?: boolean;
  }

  let { row, kind = 'mon', lazy = false }: Props = $props();

  const src = $derived(
    store.sprites[row.id] || (!publicProfile && row.img ? `${store.assetBaseUrl}${row.img}` : '')
  );
  const t0 = $derived(typesOf(row)[0]);
  const glyph = $derived((t0 && TYPE_GLYPHS[t0]) || '?');
  const formMark = $derived(row.id.includes('-') ? row.id.split('-').slice(1).map((part) => part[0]).join('').slice(0, 2).toUpperCase() : '');
  const txtClass = $derived(t0 ? `ty-txt-${t0.toLowerCase()}` : '');
</script>

<div class="{kind}-sprite" aria-hidden="true">
  {#if src}
    <img {src} alt="" loading={lazy ? 'lazy' : undefined} />
  {:else if publicProfile}
    <span class="public-sprite">
      <span class={txtClass}>{glyph}</span>{#if formMark}<b>{formMark}</b>{/if}
    </span>
  {:else}
    <span class={txtClass ? `mon-glyph ${txtClass}` : 'mon-glyph'}>{glyph}</span>
  {/if}
</div>

<style>
  .public-sprite { display: inline-grid; justify-items: center; align-content: center; line-height: 1; gap: .13em; font-family: system-ui, sans-serif; }
  .public-sprite b { font-size: .55em; letter-spacing: .02em; }
</style>
