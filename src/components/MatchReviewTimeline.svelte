<script lang="ts">
  import type { MatchEvent } from '../lib/matchNotebook.ts';

  let { events }: { events: readonly MatchEvent[] } = $props();
  const turns = $derived.by(() => {
    const grouped: Record<number, MatchEvent[]> = {};
    for (const entry of events) {
      (grouped[entry.turn] ??= []).push(entry);
    }
    return Object.entries(grouped).map(([turn, entries]) => ({ turn: Number(turn), entries }))
      .sort((a, b) => a.turn - b.turn);
  });
</script>

{#if turns.length}
  <div class="timeline" role="group" aria-label="Turn-by-turn notes">
    {#each turns as { turn, entries } (turn)}
      <section class="turn" aria-label={turn === 0 ? 'Opening sequence' : `Turn ${turn}`}>
        <h4>{turn === 0 ? 'Opening sequence' : `Turn ${turn}`}</h4>
        <ol>
          {#each entries as entry (entry.id)}
            <li>
              <span class="kind" data-kind={entry.kind}>{entry.kind}</span>
              <div>
                {#if entry.actor}<strong>{entry.actor}</strong> {/if}
                {entry.value}{#if entry.target} <span class="target">→ {entry.target}</span>{/if}
                {#if entry.detail}<span class="detail">{entry.detail}</span>{/if}
              </div>
            </li>
          {/each}
        </ol>
      </section>
    {/each}
  </div>
{:else}
  <p class="detail">No events were recorded.</p>
{/if}

<style>
  .timeline { display: grid; gap: .65rem; }
  .turn { border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; min-width: 0; }
  h4 { margin: 0; padding: .45rem .6rem; font-size: .95rem; background: var(--surface-highlight); }
  ol { margin: 0; padding: 0; list-style: none; }
  li { display: grid; grid-template-columns: 4.2rem minmax(0, 1fr); gap: .35rem; align-items: baseline;
    padding: .28rem .6rem; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .kind, .detail { font-size: .82rem; color: var(--muted); }
  .kind[data-kind='Move'], .kind[data-kind='KO'] { font-weight: 700; color: var(--accent); }
  .detail { display: block; }
  .target { color: var(--muted); }
</style>
