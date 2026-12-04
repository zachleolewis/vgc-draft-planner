<script lang="ts">
  import TypeChip from './TypeChip.svelte';
  import { fmtMoveAcc, fmtMoveTarget, type LearnsetRow } from '../lib/learnsetRows.ts';

  let { moves, onMove, label = 'Champions learnset' }: {
    moves: LearnsetRow[];
    onMove: (move: LearnsetRow) => void;
    label?: string;
  } = $props();
  const uid = $props.id();
</script>

<ul class="wiki-move-list" aria-label={label}>
  {#each moves as move (move.id)}
    <li>
      <button type="button" class="wiki-learnset-entry" data-wiki-move={move.id}
        aria-label={move.n} aria-describedby={uid + "-move-type-" + move.id + " " + uid + "-move-info-" + move.id}
        data-wiki-kind="move" data-wiki-key={move.n} onclick={() => onMove(move)}>
        <strong class="wiki-move-name">{move.n}</strong>
        <span class="wiki-move-type" id={uid + "-move-type-" + move.id}><TypeChip typeName={move.t} /><span>{move.c}</span></span>
        <span class="wiki-move-info" id={uid + "-move-info-" + move.id}>
          <span class="wiki-move-values">
            <span><small>Power</small><b>{move.bp || "-"}</b></span>
            <span><small>Accuracy</small><b>{fmtMoveAcc(move.acc)}</b></span>
            <span><small>PP</small><b>{move.pp ?? "-"}</b></span>
            <span><small>Priority</small><b>{move.pr > 0 ? "+" : ""}{move.pr ?? "-"}</b></span>
          </span>
          <span class="wiki-move-target"><small>Target</small><span>{fmtMoveTarget(move.tg)}</span></span>
          {#if move.d}<span class="wiki-move-effect">{move.d}</span>{/if}
        </span>
      </button>
    </li>
  {/each}
</ul>

<style>
  .wiki-move-list { container: learnset-rows / inline-size; min-inline-size: 0; display: grid; gap: var(--sp-1); list-style: none; margin: var(--sp-2) 0 0; padding: 0; }
  .wiki-learnset-entry {
    display: grid; gap: var(--sp-2) var(--sp-3); inline-size: 100%; min-inline-size: 0; min-block-size: 2.75rem; padding: clamp(.4rem, 2cqi, .55rem);
    background: var(--surface-inset); border: 1px solid var(--line2); color: var(--text);
    font: inherit; line-height: 1.3; text-align: left; cursor: pointer; overflow-wrap: anywhere;
  }
  .wiki-learnset-entry:is(:hover, :focus-visible) { border-color: var(--sel); background: var(--surface-highlight); }
  .wiki-move-name { color: var(--text); }
  .wiki-move-type { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; color: var(--muted); }
  .wiki-move-info { display: grid; gap: 5px 12px; min-width: 0; }
  .wiki-move-values { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.25fr) minmax(0, .65fr) minmax(0, .9fr); gap: 5px; }
  .wiki-move-info small { display: block; color: var(--muted); font-size: .84em; }
  .wiki-move-target { min-width: 0; }
  .wiki-move-effect { color: var(--muted); }
  @container learnset-rows (min-width: 28.75rem) {
    .wiki-learnset-entry { grid-template-columns: minmax(0, 1fr) minmax(0, 2.6fr); }
    .wiki-move-info { grid-column: 2; grid-row: 1 / span 2; grid-template-columns: minmax(0, 3fr) minmax(0, 1.25fr); }
    .wiki-move-effect { grid-column: 1 / -1; }
  }
  @container learnset-rows (min-width: 47.5rem) {
    .wiki-learnset-entry { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 3.6fr); align-items: start; }
    .wiki-move-info { grid-column: 3; grid-row: auto; }
  }
  @container learnset-rows (max-width: 17rem) {
    .wiki-move-values { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
