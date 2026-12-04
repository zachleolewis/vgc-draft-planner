<script lang="ts">
  import { store } from '../lib/state.svelte.ts';

  let { id, name, board = false }: { id: string; name: string; board?: boolean } = $props();
  const inRole = $derived(store.isRoleShortlisted(id));
  const watched = $derived(store.draftState.watchlist.includes(id));
</script>

{#if inRole}
  <span class="watch on watch-indicator" class:watch-in-board={board} data-watch={board ? id : undefined} title="Watching via role list">
    Watching<span class="sr-only">: {name} is saved to a role list.</span>
  </span>
{:else}
  <button type="button" class={board ? 'watch' : 'btn small'} class:on={board && watched}
    data-watch={board ? id : undefined} aria-pressed={watched}
    aria-label={board && watched ? `Watching ${name}; remove from watchlist` : `Watch ${name}`}
    onclick={event => { event.stopPropagation(); store.toggleWatch(id); }}>
    {watched ? 'Watching' : 'Watch'}
  </button>
{/if}

<style>
  .watch.on.watch-indicator { display:inline-block; width:auto; border:0; background:none; text-align:center; }
  .watch.on.watch-indicator.watch-in-board { display:block; width:100%; padding-inline:0; font-size:.875rem; line-height:1.25; }
  .watch-indicator .sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
</style>
