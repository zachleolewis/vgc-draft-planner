<script lang="ts">
  import { resolveItemArtwork } from '../lib/itemArtwork.ts';
  import { store } from '../lib/state.svelte.ts';

  interface Props {
    item: string | null | undefined;
    imageOnly?: boolean;
    lazy?: boolean;
  }

  let { item, imageOnly = false, lazy = false }: Props = $props();
  let failedSource = $state('');
  const isOffline = $derived(typeof window !== 'undefined' && Boolean(window.offlineBundle));
  const resolved = $derived(item ? resolveItemArtwork(item, store.items, store.itemSprites, isOffline, store.assetBaseUrl) : null);
</script>

{#if !resolved}
  {#if !imageOnly}<span class="muted">-</span>{/if}
{:else}
  {#if resolved.src && resolved.src !== failedSource}
    <img class="item-sprite" src={resolved.src} alt="" loading={lazy ? 'lazy' : 'eager'} decoding="async"
      onerror={(event) => { failedSource = event.currentTarget.getAttribute('src') || ''; }} />
  {/if}
  {#if !imageOnly}<span>{resolved.name}</span>{/if}
{/if}
