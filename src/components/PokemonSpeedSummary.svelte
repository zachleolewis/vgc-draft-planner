<script lang="ts">
  import { lv50Speed } from '../lib/wiki.ts';

  let { stats }: { stats: number[] } = $props();
  const bst = $derived(stats.slice(0, 6).reduce((sum, stat) => sum + (Number(stat) || 0), 0));
  const base = $derived(Number(stats[5]) || 0);
  const max = $derived(lv50Speed(base, 31, 252, 1.1));
</script>

<span data-speed-summary>
  BST {bst}{#if max != null} · Lv50 Spe: 0EV {lv50Speed(base, 31, 0, 1)} | 252+ {max} | Scarf {Math.floor(max * 1.5)} | Min {lv50Speed(base, 0, 0, 0.9)}{/if}
</span>
