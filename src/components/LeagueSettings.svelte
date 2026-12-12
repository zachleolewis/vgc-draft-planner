<script lang="ts">
  import { store } from '../lib/state.svelte.ts';
  import { leagueFromCsv, LEAGUE_FILE_LIMIT, type LeaguePack } from '../lib/leaguePacks.ts';

  import type { FormOwnership } from '../../shared/types.ts';

  const categories = [
    ['genderOwnership', 'Male and female forms'],
    ['regionalOwnership', 'Regional forms'],
    ['megaOwnership', 'Mega forms'],
    ['otherFormOwnership', 'Other forms'],
  ] as const;
  let ownership = $state<FormOwnership>({});
  let editingOwnership = $state(false);
  const loadOwnership = (rules: FormOwnership) =>
    Object.fromEntries(categories.map(([field]) => [field, rules[field] ?? 'species']));

  function saveOwnership() {
    try {
      store.saveLeagueOwnership(ownership);
      editingOwnership = false;
      error = '';
    } catch (e) { error = (e as Error).message; }
  }
  let editing = $state(false);
  let name = $state('');
  let pointCap = $state<number | undefined>(undefined);
  let pickCount = $state<number | undefined>(undefined);
  let coachCount = $state<number | undefined>(undefined);
  let freeAgentLimit = $state<number | undefined>(undefined);
  let tradeLimitPerPartner = $state<number | undefined>(undefined);
  let csv = $state('');
  let minPickCount = $state<number | undefined>(undefined);
  let draftNotes = $state('');
  let preview = $state.raw<ReturnType<typeof store.reviewLeaguePack> | null>(null);
  let error = $state('');
  let request = 0;

  function begin() {
    const pack = store.currentLeague;
    name = pack.name + ' Copy';
    ownership = loadOwnership(pack);
    editingOwnership = false;
    pointCap = pack.pointCap; pickCount = pack.pickCount; coachCount = pack.coachCount;
    freeAgentLimit = pack.freeAgentLimit; tradeLimitPerPartner = pack.tradeLimitPerPartner;
    minPickCount = pack.minPickCount; draftNotes = pack.draftNotes ?? '';
    csv = ''; error = ''; preview = null; editing = true;
  }
  function review() {
    try {
      error = '';
      const rules = { name, regulation: store.currentLeague.regulation, pointCap, pickCount, coachCount,
        freeAgentLimit, tradeLimitPerPartner, ...ownership, minPickCount, draftNotes: draftNotes.trim() || undefined } as LeaguePack;
      const raw = csv.trim() ? leagueFromCsv(csv, rules, store.catalogRows)
        : { ...rules, schemaVersion: 1, entries: store.currentLeague.entries };
      preview = store.reviewLeaguePack(raw);
      editing = false;
    } catch (e) { error = (e as Error).message; }
  }
  async function readFile(event: Event, json: boolean) {
    const el = event.currentTarget as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    const own = ++request;
    error = ''; preview = null;
    try {
      if (file.size > LEAGUE_FILE_LIMIT) throw new Error('Choose a file under 1 MiB.');
      const body = await file.text();
      if (own !== request) return;
      if (json) {
        preview = store.reviewLeaguePack(JSON.parse(body));
        const pack = preview.pack;
        ownership = loadOwnership(pack);
        editingOwnership = false;
        name = pack.name; pointCap = pack.pointCap; pickCount = pack.pickCount;
        coachCount = pack.coachCount; freeAgentLimit = pack.freeAgentLimit; tradeLimitPerPartner = pack.tradeLimitPerPartner;
        minPickCount = pack.minPickCount; draftNotes = pack.draftNotes ?? '';
        csv = 'Form ID,Points,Status\n' + pack.entries.map((entry) => [entry.formId, entry.points ?? '', entry.status].join(',')).join('\n');
        editing = false;
      } else { csv = body; }
    } catch (e) { if (own === request) error = (e as Error).message; }
  }
  function save() {
    if (!preview || preview.issues.length) return;
    try {
      const switched = store.addLeaguePack(preview.pack);
      preview = null;
      error = switched ? '' : 'League saved. Resolve or export the draft before switching.';
    } catch (e) { error = (e as Error).message; }
  }
</script>

<section class="settings-card" aria-labelledby="league-title">
  <h3 id="league-title">Draft leagues</h3>
  <p class="help">Restore a full backup in Plans. League JSON here is rules and prices only.</p>
  <label class="field">Active league
    <select value={store.activeLeagueId} onchange={(event) => {
      if (!store.switchLeague(event.currentTarget.value)) event.currentTarget.value = store.activeLeagueId;
      ++request; preview = null; editing = false; editingOwnership = false;
    }}>
      <option value="">{store.defaultLeague.name} (Built-in)</option>
      {#each store.leagueSlots as slot (slot.id)}
        <option value={slot.id}>{store.leagueOptionName(slot.id)}</option>
      {/each}
    </select>
  </label>
  <p class="help">{store.currentLeague.regulation} · {store.currentLeague.coachCount} coaches · {store.currentLeague.pointCap} points · {store.currentLeague.pickCount} picks · separate draft saves</p>
  <p class="help">Separate draft picks: {categories.filter(([field]) => store.formOwnership[field] === 'split').map(([,label]) => label).join(', ') || 'None'}. Remaining categories share a lock.</p>
  {#if store.currentLeague.draftNotes}<p class="help">{store.currentLeague.draftNotes}</p>{/if}
  {#if store.currentLeague.minPickCount && store.currentLeague.minPickCount !== store.currentLeague.pickCount}
    <p class="help">League allows {store.currentLeague.minPickCount}–{store.currentLeague.pickCount} picks. Live tracking uses {store.currentLeague.pickCount} slots per coach.</p>
  {/if}
  <div class="actions">
    {#if store.activeLeagueId}<button type="button" class="btn small" onclick={() => { ownership = loadOwnership(store.formOwnership); editingOwnership = true; editing = false; preview = null; error = ''; }}>Edit form ownership</button>{/if}
    <button type="button" class="btn small" onclick={begin}>Create league</button>
    <button type="button" class="btn small" onclick={() => store.exportLeaguePack()}>Export league JSON</button>
  </div>
  <div class="fields">
    <label class="field">Import league JSON <input type="file" accept=".json,application/json" onchange={(event) => readFile(event, true)} /></label>
  </div>
  <p class="help">One league JSON: rules and form prices, no picks or notes.</p>

  {#if editingOwnership}
    {@render ownershipFields()}
    <div class="actions">
      <button type="button" class="btn" onclick={saveOwnership}>Save form ownership</button>
      <button type="button" class="btn small" onclick={() => { editingOwnership = false; error = ''; }}>Cancel</button>
    </div>
  {/if}
  {#if editing}
    {@render ownershipFields()}
    <div class="fields">
      <label class="field">League name <input maxlength="80" bind:value={name} /></label>
      <label class="field">Point cap <input type="number" min="1" max="100000" step="1" bind:value={pointCap} /></label>
      <label class="field">Picks per coach <input type="number" min="1" max="99" step="1" bind:value={pickCount} /></label>
      <label class="field">Coaches <input type="number" min="2" max="999" step="1" bind:value={coachCount} /></label>
      <label class="field">Free-agent limit <input type="number" min="0" max="999" step="1" bind:value={freeAgentLimit} /></label>
      <label class="field">Trade limit per partner <input type="number" min="0" max="999" step="1" bind:value={tradeLimitPerPartner} /></label>
    </div>
    <div class="fields">
      <label class="field">Minimum picks (optional) <input type="number" min="1" max={pickCount ?? 99} step="1" bind:value={minPickCount} /></label>
      <label class="field">Draft notes (optional) <input maxlength="600" bind:value={draftNotes} /></label>
    </div>
    <label class="field">Price spreadsheet (optional) <input type="file" accept=".csv,text/csv" onchange={(event) => readFile(event, false)} /></label>
    <label class="field">Price sheet (optional)
      <textarea maxlength={LEAGUE_FILE_LIMIT} rows="5" bind:value={csv} placeholder="Pokémon,Points,Status"></textarea>
    </label>
    <p class="help">CSV: Pokémon, Points, optional Status (bans). Blank points stay unpriced. No CSV copies active prices.</p>
    <div class="actions">
      <button type="button" class="btn" onclick={review}>Review league</button>
      <button type="button" class="btn small" onclick={() => { editing = false; error = ''; }}>Cancel</button>
    </div>
  {/if}
  {#if preview}
    <div class="review" aria-live="polite">
      <h4>Review {preview.pack.name}</h4>
      <p>{preview.pack.coachCount} coaches · {preview.pack.pointCap} points · {preview.pack.minPickCount && preview.pack.minPickCount !== preview.pack.pickCount ? preview.pack.minPickCount + '–' : ''}{preview.pack.pickCount} picks</p>
      {#if preview.pack.draftNotes}<p>{preview.pack.draftNotes}</p>{/if}
      <p>{preview.priced} priced · {preview.unpriced} unpriced · {preview.banned} excluded</p>
      {#if preview.issues.length}
        <ul>{#each preview.issues.slice(0, 8) as issue, index (index)}<li>{issue}</li>{/each}</ul>
      {/if}
      {#if preview.cheapest === null}
        <p>Too few priced species to fill a roster.</p>
      {:else if preview.cheapest > preview.pack.pointCap}
        <p>The cheapest complete roster costs {preview.cheapest} points, over this cap.</p>
      {:else}
        <p>Cheapest complete roster: {preview.cheapest} points.</p>
      {/if}
      <div class="actions">
        <button type="button" class="btn" disabled={preview.issues.length > 0} onclick={save}>Save and switch</button>
        <button type="button" class="btn small" onclick={() => { preview = null; editing = true; }}>Back to edit</button>
        <button type="button" class="btn small" onclick={() => { preview = null; error = ''; }}>Cancel import</button>
      </div>
    </div>
  {/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}
</section>

{#snippet ownershipFields()}
  <fieldset class="fields">
    <legend>Form ownership</legend>
    {#each categories as [field, label] (field)}
      <label class="field">{label}
        <select bind:value={ownership[field]}>
          <option value="split">Separate draft picks</option>
          <option value="species">Shared draft lock</option>
        </select>
      </label>
    {/each}
    <p class="help">Draft rights only. A Mega still shares its base form’s slot on the same roster.</p>
  </fieldset>
{/snippet}

<style>
  section { container-type: inline-size; min-width: 0; }
  .fields, .actions { display: flex; flex-wrap: wrap; gap: .55rem .75rem; margin-block: .55rem; align-items: end; }
  .fields .field { flex: 1 1 12rem; min-width: min(100%, 10rem); }
  .field { display: grid; gap: .25rem; }
  select, input, textarea { max-width: 100%; min-width: 0; width: 100%; box-sizing: border-box; }
  textarea { resize: vertical; }
  .review { padding: .7rem; border: 1px solid currentColor; border-radius: .35rem; overflow-wrap: anywhere; }
  h4, p { margin-block: .35rem; }
  .error { overflow-wrap: anywhere; }
</style>
