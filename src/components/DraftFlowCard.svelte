<script lang="ts">
  import { Handle, Position, type NodeProps } from '@xyflow/svelte';
  import { typesOf } from '../../shared/scoring.ts';
  import type { DraftFlowGraphNode } from '../lib/draftFlowGraph.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';

  let { data }: NodeProps<DraftFlowGraphNode> = $props();
  const types = $derived(data.row ? typesOf(data.row) : []);
</script>

{#if data.kind === 'heading'}
  <div class="df-node-heading">
    <span>{data.kicker}</span><strong>{data.title}</strong>
  </div>
{:else}
  <div
    class="df-node df-node--{data.kind} df-tone-{data.tone}"
    class:df-node-mon={Boolean(data.row) && (data.kind==='choice'||data.kind==='candidate')}
    class:df-node-active={data.active}
    class:df-node-blocked={data.unavailable}
    class:df-node-history={data.history}
    data-draft-flow-node={data.kind}
  >
    {#if !data.start}
      <Handle type="target" position={Position.Left} isConnectable={false} />
    {/if}
    <div class="df-node-top">
      <span class="df-kicker">{data.kicker}{#if data.kind==='choice'&&data.unavailable} · BLOCKED{/if}</span>
      {#if data.badge}<span class="df-badge">{data.badge}</span>{/if}
    </div>
    <div class="df-node-identity">
      {#if data.row}<SpriteIcon row={data.row} />{/if}
      <div>
        <strong class="df-node-title">{data.title}</strong>
        {#if types.length}
          <div class="df-type-row">{#each types as type (type)}<TypeChip typeName={type} />{/each}</div>
        {/if}
      </div>
    </div>
    {#if data.subtitle}<p class="df-node-subtitle">{data.subtitle}</p>{/if}
    {#if data.items?.length}
      <ul class="df-node-items" aria-hidden="true">
        {#each data.items as item (item.order)}
          <li class:df-row-blocked={item.unavailable}><span>{item.order}</span>{item.name}</li>
        {/each}
      </ul>
    {/if}
    {#if data.hint}<span class="df-node-hint">{data.hint}</span>{/if}
    {#if !data.end}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    {/if}
    {#if data.target}
      <button
        class="df-node-hit nodrag nopan"
        type="button"
        aria-label={data.kicker + ' ' + data.title + (data.kind==='candidate' && data.subtitle?' · '+data.subtitle:'')}
        title={data.onContinue ? 'Double-click to open the branch after ' + data.title : data.subtitle ? data.title + ' · ' + data.subtitle : data.title}
        aria-keyshortcuts={data.onContinue ? 'Shift+Enter' : undefined}
        ondblclick={event => {
          if (!data.target || !data.onContinue) return;
          event.stopPropagation();
          data.onContinue(data.target);
        }}
        onkeydown={event => {
          if (event.key !== 'Enter' || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !data.onContinue || !data.target) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) data.onContinue(data.target);
        }}
        aria-current={data.active ? 'true' : undefined}
        onclick={event => {
          event.stopPropagation();
          if (data.target && (!data.onContinue || event.detail < 2)) {
            const mouse = event instanceof PointerEvent && event.pointerType === 'mouse';
            data.onOpen?.(data.target, Boolean(data.onContinue && event.detail === 1 && mouse));
          }
        }}
      ></button>
    {/if}
  </div>
{/if}
