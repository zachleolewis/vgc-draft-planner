<script lang="ts">
  import { tick } from 'svelte';
  import { useSvelteFlow, useViewport } from '@xyflow/svelte';
  import type { DraftFlowGraphEdge, DraftFlowGraphNode } from '../lib/draftFlowGraph.ts';

  interface Props {
    focusId: string;
    resetKey: string;
    descendants: boolean;
    narrow: boolean;
    expanded: boolean;
    rounds: number[];
  }

  let { focusId, resetKey, descendants, narrow, expanded, rounds }: Props = $props();
  const flow = useSvelteFlow<DraftFlowGraphNode, DraftFlowGraphEdge>();
  const viewport = useViewport();
  let lastReset: string | undefined;
  const duration = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170;

  function focus(id: string, zoom = 1) {
    const node = flow.getNode(id);
    if (!node) return;
    void flow.setCenter(
      node.position.x + (node.measured?.width ?? 260) / 2,
      node.position.y + (node.measured?.height ?? 120) / 2,
      { zoom, duration: duration() },
    );
  }

  function jump(round?: number) {
    const node = round == null ? undefined : flow.getNode('full-heading-'+round);
    const zoom = .92;
    return flow.setViewport({ x: 14 - (node?.position.x ?? 0) * zoom, y: 10, zoom }, { duration: duration() });
  }

  function fit() {
    return flow.fitView({ padding: 0.10, maxZoom: 1, duration: duration() });
  }

  $effect(() => {
    const key = resetKey;
    if (lastReset === undefined || lastReset === key) { lastReset = key; return; }
    lastReset = key;
    const id = focusId;
    let cancelled = false;
    void tick().then(() => requestAnimationFrame(() => {
      if (cancelled) return;
      if (expanded) void jump(narrow ? rounds[0] : undefined);
      else if (narrow) focus(id, .92);
      else void fit();
    }));
    return () => { cancelled = true; };
  });
</script>

<div class="df-map-controls nodrag nopan" aria-label="Map controls" role="group">
  <button type="button" class="btn small" aria-label="Zoom out" onclick={() => flow.zoomOut({ duration: duration() })}>−</button>
  <span aria-label="Zoom level">{Math.round(viewport.current.zoom * 100)}%</span>
  <button type="button" class="btn small" aria-label="Zoom in" onclick={() => flow.zoomIn({ duration: duration() })}>+</button>
  <button type="button" class="btn small" onclick={fit}>Fit</button>
  <button type="button" class="btn small" onclick={() => focus(focusId)}>Focus</button>
  {#if rounds.length > 1}
    <select aria-label="Jump to round" onchange={event => {
      void jump(Number(event.currentTarget.value));
      event.currentTarget.value = '';
    }}>
      <option value="" disabled selected>Jump to round</option>
      {#each rounds as round (round)}<option value={round}>Round {round}</option>{/each}
    </select>
  {/if}
  {#if descendants}<button type="button" class="btn small" aria-label="Later: jump to shared rounds" onclick={() => focus('later')}>Later →</button>{/if}
</div>
