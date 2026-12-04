<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { store } from '../lib/state.svelte.ts';
  import { getPreviewEvidence, previewCandidates, previewRoles, previewSource, submittedRoleSources, submittedRoleTeams } from '../lib/rolePreview.ts';

  let { onInspect }: { onInspect?: (id: string) => void } = $props();
  let open = $state(false);
  let roleId = $state('weather:snow:setter');
  let observedOnly = $state(false);
  let budget = $state('');
  const role = $derived(previewRoles.find((entry) => entry.id === roleId) ?? previewRoles[0]);
  const groups = [...new Set(previewRoles.map((entry) => entry.group))];
  const selected = $derived(open && store.selectedRow ? getPreviewEvidence(store.selectedRow, role, store.wikiDex) : null);
  const otherObserved = $derived.by(() => {
    const row = store.selectedRow;
    if (!open || !row) return [];
    return previewRoles.filter((entry) => entry.id !== role.id).flatMap((entry) => {
      const evidence = getPreviewEvidence(row, entry, store.wikiDex);
      return evidence.count ? [{ entry, evidence }] : [];
    });
  });
  const taken = $derived(store.draftState.mode === 'pre-draft' ? store.planIds : store.allRosteredIds);
  const matches = $derived(open ? previewCandidates(store.data, role, store.wikiDex, taken, budget === '' ? Infinity : Number(budget),
    observedOnly, (id) => store.scoreFor(id)) : []);
</script>

<details class="preview" bind:open>
  <summary>Role evidence explorer</summary>
  {#if open}
    <div class="preview-body">
      <p>Weather and terrain are separate, as are setters and beneficiaries. This explorer shows why a Pokémon qualifies without changing your picks or settings.</p>
      <div class="controls">
        <label>Draft job
          <select class="input" bind:value={roleId}>
            {#each groups as group (group)}
              <optgroup label={group}>
                {#each previewRoles.filter((entry) => entry.group === group) as entry (entry.id)}
                  <option value={entry.id}>{roleLabel(entry.label)}</option>
                {/each}
              </optgroup>
            {/each}
          </select>
        </label>
        <label>Max points
          <input class="input" value={budget} inputmode="numeric" pattern="[0-9]*"
            placeholder="Any" oninput={(event) => { budget = event.currentTarget.value.replace(/\D/g, ''); }} />
        </label>
      </div>
      <label class="toggle"><input type="checkbox" bind:checked={observedOnly} /> Submitted builds only</label>
      {#if !submittedRoleTeams && !previewSource.teams}
        <p class="muted">This catalog has no submitted tournament builds.</p>
      {:else if role.group === 'Offense'}
        <p class="muted">{submittedRoleTeams} complete submitted teams across
          {#each submittedRoleSources as source, index (source.url)}{index ? ', ' : ''}<a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>{/each}.
          Offensive labels describe registered movesets, not damage rolls or what was brought to battle. Missing labels mean no matching build was found.
          Trick Room attacker requires a slow offensive build and a separate registered setter.</p>
      {:else}
      <p class="muted"><a href={previewSource.url} target="_blank" rel="noreferrer">{previewSource.title}</a>:
        {previewSource.teams} complete submitted teams. Counts describe registered builds, not what was played. Possible tools come from the Champions learnset and form catalog; a match isn’t proof of a full build.</p>
      {/if}
      {#if selected && store.selectedRow}
        <div class="selection">
          <strong>{store.selectedRow.n}: {roleLabel(role.label)}</strong>
          {#if selected.count}<p>{selected.count}/{selected.sets} submitted builds · {selected.reasons.join(', ')}</p>
          {:else if selected.possible.length}<p>Possible tools · {selected.possible.join(', ')}</p>
          {:else}<p>No matching evidence in this preview.</p>{/if}
          {#if otherObserved.length}
            <details>
              <summary>Other jobs on submitted builds</summary>
              <ul aria-label="Other observed roles">
                {#each otherObserved as { entry, evidence } (entry.id)}
                  <li>{roleLabel(entry.label)}: {evidence.count}/{evidence.sets} · {evidence.reasons.join(', ')}</li>
                {/each}
              </ul>
              <p class="muted">These jobs may come from different builds.</p>
            </details>
          {/if}
        </div>
      {/if}
      <h3>Available candidates <span class="muted">({matches.length})</span></h3>
      <p class="muted">Submitted builds first, then existing Balanced score. Already rostered species are excluded.</p>
      {#if matches.length}
        <ul aria-label="Available role alternatives">
          {#each matches as { row, evidence, score } (row.id)}
            <li>
              <div class="result-head">
                <button class="btn small" type="button" title="Open in Pick Inspector" onclick={() => { if (onInspect) onInspect(row.id); else void store.selectMon(row.id); }}>{row.n}</button>
                <span>{row.c}p{score == null ? '' : ' · ' + score.toFixed(1) + ' score'}</span>
              </div>
              {#if evidence.count}
                <span>{evidence.count}/{evidence.sets} submitted builds · {evidence.reasons.join(', ')}</span>
              {:else}
                <span class="muted">Possible tools · {evidence.possible.join(', ')}</span>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p>No available candidates match this role and point limit. Missing evidence is not proof a Pokémon can’t do the job.</p>
      {/if}
    </div>
  {/if}
</details>

<style>
  .preview { margin: 0 0 10px; padding: 8px; border: 1px solid var(--line2); min-width: 0; }
  summary { cursor: pointer; color: var(--accent); }
  .preview-body { overflow-wrap: anywhere; }
  p { margin: 7px 0; }
  h3 { margin-bottom: 0; }
  .controls { display: grid; grid-template-columns: minmax(0, 2fr) minmax(74px, 1fr); gap: 7px; }
  .controls label { display: grid; gap: 3px; min-width: 0; }
  .controls .input { min-width: 0; width: 100%; }
  .toggle { display: flex; gap: 6px; margin-top: 8px; }
  .selection { border-left: 2px solid var(--accent); padding-left: 7px; }
  ul { padding: 0; margin: 5px 0 0; list-style: none; }
  li { border-top: 1px solid var(--line2); padding: 6px 0; }
  .result-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
</style>
