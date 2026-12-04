<script lang="ts">
  import { Background, BackgroundVariant, SvelteFlow, SvelteFlowProvider } from '@xyflow/svelte';
  import '@xyflow/svelte/dist/style.css';
  import type { DraftFlowGraphEdge, DraftFlowGraphNode } from '../lib/draftFlowGraph.ts';
  import DraftFlowCard from './DraftFlowCard.svelte';
  import DraftFlowMapControls from './DraftFlowMapControls.svelte';

  interface Props {
    nodes: DraftFlowGraphNode[];
    edges: DraftFlowGraphEdge[];
    focusId: string;
    resetKey: string;
    descendants: boolean;
    expanded: boolean;
  }

  let { nodes, edges, focusId, resetKey, descendants, expanded }: Props = $props();
  const rounds = $derived(expanded ? nodes.filter(node => node.id.startsWith('full-heading-'))
    .map(node => Number(node.id.slice('full-heading-'.length))) : []);
  const nodeTypes = { draft: DraftFlowCard };
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
</script>

<div class="df-canvas-wrap">
  <SvelteFlowProvider>
    <div class="df-viewport" aria-label="Draft flow canvas" role="group">
      <SvelteFlow
        {nodes} {edges} {nodeTypes}
        fitView={!narrow}
        fitViewOptions={{ padding: 0.09, maxZoom: 1 }}
        initialViewport={{ x: 12, y: 12, zoom: 0.92 }}
        minZoom={expanded ? 0.04 : 0.17}
        maxZoom={1.8}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        deleteKey={[]}
        zoomOnDoubleClick={false}
        zoomOnScroll
        panOnDrag
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.15} patternColor="var(--line2)" bgColor="var(--surface-inset)" />
      </SvelteFlow>
    </div>
    <DraftFlowMapControls {focusId} {resetKey} {descendants} {narrow} {expanded} {rounds} />
  </SvelteFlowProvider>
</div>
