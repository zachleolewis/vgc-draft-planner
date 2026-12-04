<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { coachRoles, DEFAULT_ROLE_PREVIEW } from '../lib/coachRoles.ts';
  import { store } from '../lib/state.svelte.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { ids }: { ids: string[] } = $props();
  let expanded = $state<Record<string, boolean>>({});
  const roster = $derived(ids.map(id => {
    const row = store.dataById.get(id) ?? null;
    const {strong,other} = coachRoles(row);
    const cost = store.rosterCostFor(id);
    const estimated = cost !== null && store.rosterCostEstimatedFor(id);
    return { id, row, name: row?.n ?? id, cost, estimated, shown: strong.slice(0, DEFAULT_ROLE_PREVIEW),
      extra: strong.slice(DEFAULT_ROLE_PREVIEW), other };
  }));
</script>

<ul class="coach-roster" aria-label="Roster">
  {#each roster as member (member.id)}
    <li class="roster-member">
      <div class="roster-line">
        {#if member.row}<SpriteIcon row={member.row} compact lazy />{/if}
        <strong>{member.name}</strong>
        <span class="roster-cost" title={member.cost === null ? 'Acquisition cost unknown' : member.estimated ? 'Estimated acquisition cost' : 'Recorded acquisition cost'}>
          {#if member.cost === null}? pts{:else}{member.estimated ? '≈' : ''}{member.cost} pt{member.cost === 1 ? '' : 's'}{/if}
        </span>
      </div>
      {#if member.shown.length || member.extra.length || member.other.length}
        <div class="roster-meta">
          {#if member.shown.length}
            <ul class="evidence major" aria-label={'Strong observed roles for ' + member.name}>
              {#each member.shown as entry (entry.role)}
                {#if entry.evidence}
                  <li title={entry.evidence.count + '/' + entry.evidence.sample + ' submitted sets'}>
                    <span>{roleLabel(entry.role)}</span> <b>{entry.evidence.percent}</b>
                  </li>
                {/if}
              {/each}
            </ul>
          {/if}
          {#if member.extra.length + member.other.length}
            <button type="button" class="more-trigger" aria-expanded={!!expanded[member.id]}
              aria-label={'More roles for ' + member.name}
              onclick={() => { expanded[member.id] = !expanded[member.id]; }}>
              {expanded[member.id] ? '−' : '+'}{member.extra.length + member.other.length}<span class="roles-word">roles</span>
            </button>
          {/if}
        </div>
      {/if}
      {#if expanded[member.id]}
        <div class="more">
          {#if member.extra.length}
            <ul class="evidence major" aria-label={'Additional strong roles for ' + member.name}>
              {#each member.extra as entry (entry.role)}
                {#if entry.evidence}<li><span>{roleLabel(entry.role)}</span><span>{entry.evidence.count}/{entry.evidence.sample} · {entry.evidence.percent}</span></li>{/if}
              {/each}
            </ul>
          {/if}
          {#if member.other.length}
            <ul class="evidence minor" aria-label={'Less supported roles for ' + member.name}>
              {#each member.other as entry (entry.role)}
                <li><span>{roleLabel(entry.role)}</span>
                  <span>{entry.evidence ? entry.evidence.count + '/' + entry.evidence.sample + ' · ' + entry.evidence.percent : 'Capability only'}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ul>
<style>
  .coach-roster, .evidence { list-style: none; margin: 0; padding: 0; }
  .coach-roster { container: coach-roster / inline-size; }
  .roster-member { min-width: 0; padding-block: .28rem; border-block-end: 1px solid var(--line); }
  .roster-member:last-child { border-block-end: 0; }
  .roster-line { display: grid; grid-template-columns: 2rem minmax(0, 1fr) auto; align-items: center; gap: .35rem; min-width: 0; font-size: var(--fs-sm); }
  .roster-line strong { grid-column: 2; min-width: 0; overflow-wrap: anywhere; }
  .roster-cost { color: var(--cost); font-size: var(--fs-xs); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .roster-meta { display: flex; gap: .25rem; align-items: baseline; padding-inline-start: 2.35rem; }
  .roster-meta .evidence { flex: 1; min-width: 0; }
  .evidence { display: grid; gap: .18rem; font-size: var(--fs-xs); }
  .evidence li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .35rem; align-items: baseline; }
  .major { color: var(--text); }
  .major b { color: var(--good); font-weight: 400; white-space: nowrap; }
  .minor { color: var(--muted); }
  .minor li { grid-template-columns: 1fr; gap: 0; }
  .more { margin-top: .18rem; padding-inline-start: 2.18rem; }
  .more-trigger {
    border: 1px solid transparent; background: none; color: var(--accent2); font: inherit;
    font-size: var(--fs-xs); min-height: 24px; margin-inline-start: auto; padding-inline: .18rem; white-space: nowrap; cursor: pointer;
  }
  .more-trigger:hover, .more-trigger[aria-expanded=true] { border-color: var(--line); }
  .roles-word { margin-inline-start: .35em; }
  @container coach-roster (width < 13rem) { .roles-word { display: none; } }
  .more .evidence { padding-inline-start: .4rem; margin: .2rem 0; }
</style>
