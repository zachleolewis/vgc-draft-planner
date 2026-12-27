<script lang="ts">
  import type { CompactRow, WikiDex } from '../../shared/types.ts';
  import { typesOf } from '../../shared/scoring.ts';
  import {
    buildAttackCoverage,
    CHAMPIONS_COVERAGE_SOURCE,
    defenseCoverage,
    defensiveAbilityNotes,
    type CoverageExample,
  } from '../lib/typingCoverage.ts';
  import { championsMdWikiAbilities, championsMdWikiMoves } from '../lib/championsMdWiki.ts';
  import { normWiki } from '../lib/wiki.ts';
  import TypeChip from './TypeChip.svelte';

  let { row, wikiDex: _wikiDex, showRanked = true, moveIds, abilityNames }: {
    row: CompactRow; wikiDex: WikiDex | null; showRanked?: boolean; moveIds?: readonly string[]; abilityNames?: readonly string[];
  } = $props();
  const observed = $derived(new Set(showRanked ? [...(row.mv ?? []), ...(row.sdm ?? [])].map((move) => normWiki(move.name)) : []));
  const defense = $derived(defenseCoverage(typesOf(row)));
  const attack = $derived(buildAttackCoverage(row, moveIds ?? championsMdWikiMoves(row)));
  const abilityNotes = $derived(
    defensiveAbilityNotes(abilityNames ?? championsMdWikiAbilities(row))
  );

  function examples(moves: CoverageExample[]): string {
    return ordered(moves).slice(0, 2).map(move => move.name + (observed.has(move.id) ? '*' : '')).join(', ');
  }

  function ordered(moves: CoverageExample[]) {
    return [...moves].sort((a, b) => Number(observed.has(b.id)) - Number(observed.has(a.id)));
  }
</script>

<section class="typing" aria-label="Typing and coverage">
  <h3>Typing &amp; coverage</h3>

  <h4>Incoming damage by type</h4>
  {#if defense}
    <div class="defense">
      {#each defense as group (group.multiplier)}
        <div class="group">
          <strong>{group.multiplier}×</strong>
          <div class="chips">
            {#each group.types as type (type)}
              <TypeChip typeName={type} />
            {/each}
          </div>
        </div>
      {/each}
    </div>
    <p class="muted">Base typing. Unlisted: 1×.</p>
  {:else}
    <p class="muted">Typing data unavailable.</p>
  {/if}
  {#if abilityNotes.length}
    <details>
      <summary>Ability effects ({abilityNotes.length})</summary>
      <ul class="ability-notes">
        {#each abilityNotes as { name, note } (name)}
          <li><strong>{name}:</strong> {note}</li>
        {/each}
      </ul>
    </details>
  {/if}

  <details class="attacks" open>
    <summary>Super-effective moves{attack?.rows.length ? ' (' + attack.rows.length + ' target types)' : ''}</summary>
    {#if attack?.rows.length}
      <p class="muted">
        Single types. STAB matches this form’s type.
      </p>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users must be able to scroll this region) -->
      <div class="coverage-table" role="region" aria-label="Move coverage by target type" tabindex="0">
        <table>
          <thead>
            <tr><th scope="col">Target</th><th scope="col">STAB</th><th scope="col">Other moves</th></tr>
          </thead>
          <tbody>
            {#each attack.rows as hit (hit.target)}
              <tr>
                <th scope="row"><TypeChip typeName={hit.target} /></th>
                <td>
                  {#if hit.stab.length}
                    {examples(hit.stab)}{#if hit.stab.length > 2}
                      <span class="muted" title={ordered(hit.stab).slice(2).map(move => move.name).join(', ')}>+{hit.stab.length - 2}</span>
                    {/if}
                  {:else}
                    <span class="muted">—</span>
                  {/if}
                </td>
                <td>
                  {#if hit.other.length}
                    {examples(hit.other)}{#if hit.other.length > 2}
                      <span class="muted" title={ordered(hit.other).slice(2).map(move => move.name).join(', ')}>+{hit.other.length - 2}</span>
                    {/if}
                  {:else}
                    <span class="muted">—</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="muted">
        Learnable moves from the <a href={CHAMPIONS_COVERAGE_SOURCE} target="_blank" rel="noopener noreferrer">Showdown Champions snapshot</a>, not a recommended set.
        {#if attack.omitted.length}
          <span title={attack.omitted.join(', ')}>Excludes variable-type and fixed-damage moves.</span>
        {/if}
      </p>
    {:else if attack}
      <p class="muted">No standard super-effective moves in this snapshot.</p>
    {:else}
      <p class="muted">No Champions learnset. Older moves excluded.</p>
    {/if}
  </details>
</section>

<style>
  .typing {
    min-width: 0;
    margin: 10px 0;
    padding: 8px;
    border: 1px solid var(--line2);
  }
  h3, h4, p, ul {
    margin: 0 0 6px;
  }
  h3 {
    text-transform: uppercase;
    font-size: 1em;
  }
  h4 {
    margin-top: 8px;
    font-size: 0.95em;
  }
  .defense {
    display: grid;
    gap: 3px;
    margin-bottom: 5px;
  }
  .group {
    display: grid;
    grid-template-columns: 5ch minmax(0, 1fr);
    align-items: start;
    gap: 4px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  summary {
    cursor: pointer;
  }
  .attacks {
    margin-top: 8px;
  }
  .attacks > p, .ability-notes {
    margin: 5px 0 0;
  }
  .coverage-table {
    overflow-x: auto;
    margin: 5px 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: inherit;
  }
  th, td {
    padding: 3px 4px;
    text-align: left;
    vertical-align: top;
    border-bottom: 1px solid var(--line2);
  }
</style>
