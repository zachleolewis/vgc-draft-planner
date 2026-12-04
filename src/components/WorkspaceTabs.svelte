<script lang="ts">
  import { tick } from 'svelte';
  import { WORKSPACES, type WorkspaceId } from '../lib/workspaces.ts';

  interface Props {
    active: WorkspaceId;
    compareCount: number;
    onSelect: (id: WorkspaceId) => void;
  }
  let { active, compareCount, onSelect }: Props = $props();
  let focused = $derived(active);
  const tabs = Object.keys(WORKSPACES) as WorkspaceId[];

  async function moveTo(id: WorkspaceId) {
    focused = id;
    await tick();
    document.getElementById('workspace-tab-'+id)?.focus({ preventScroll: true });
  }

  function keydown(event: KeyboardEvent, id: WorkspaceId) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const i = tabs.indexOf(id);
    const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
      : event.key === 'ArrowLeft' ? tabs[(i + tabs.length - 1) % tabs.length]
      : event.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length] : undefined;
    if (target) {
      event.preventDefault();
      void moveTo(target);
    }
  }
</script>

<nav id="workspace-navigation" class="workspaces" aria-label="Planner workspaces">
  <div class="workspace-tabs" role="tablist" aria-label="Workspaces" onfocusout={event => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) focused = active;
  }}>
    {#each tabs as id (id)}
      <button class="worktab" id={'workspace-tab-'+id} type="button" role="tab"
        aria-controls={'workspace-panel-'+id} aria-selected={active===id}
        aria-describedby={id==='compare' && compareCount ? 'workspace-compare-count' : undefined}
        tabindex={focused===id ? 0 : -1}
        onfocus={() => focused=id} onkeydown={event=>keydown(event,id)} onclick={()=>onSelect(id)}>
        {WORKSPACES[id]}{#if id==='compare' && compareCount}<span class="worktab-count" aria-hidden="true">{compareCount}</span>{/if}
      </button>
    {/each}
  </div>
  <span id="workspace-compare-count" hidden>{compareCount} pinned Pokémon</span>
</nav>

<style>
  .workspaces {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0 .55rem;
    padding: .3rem var(--sp-3) 0;
    background: var(--chrome-bg);
    border-bottom: 1px solid var(--line2);
    min-width: 0;
  }
  .workspace-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; min-width: 0; }
  .worktab {
    font: inherit;
    font-weight: 700;
    min-height: 36px;
    max-width: 100%;
    padding: .28rem .75rem;
    border: 1px solid var(--line2);
    border-bottom: 0;
    color: var(--text);
    background: var(--surface-inset);
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .worktab[aria-selected="true"] {
    color: var(--sel);
    background: var(--surface-selected);
    border-color: var(--sel);
    box-shadow: inset 0 -2px 0 var(--sel);
  }
  .worktab-count {
    display: inline-block;
    margin-inline-start: .35em;
    padding-inline: .28em;
    color: var(--accent);
    border: 1px solid var(--line2);
    font-size: .84em;
  }
  .workspaces :is(button):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (max-width: 620px) {
    .workspaces { gap: .18rem .3rem; padding-inline: var(--sp-2); }
    .worktab { padding-inline: .45rem; min-height: 36px; }
  }
</style>
