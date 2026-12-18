<script lang="ts">
  import { publicProfile } from '../lib/profile.ts';
  import { tick } from 'svelte';
  import { readPlan } from '../lib/planStorage.ts';
  import { defaultState, exportFullBackup } from '../lib/migrate.ts';
  import { isLeagueBackup } from '../lib/leagueBackup.ts';
  import {
    describeDraft,
    readCheckpoint,
    validateRecovery,
    writeCheckpoint,
    type Checkpoint,
    type Replacement,
  } from '../lib/draftRecovery.ts';
  import ReplacementReview from './ReplacementReview.svelte';
  import ScoringSettings from './ScoringSettings.svelte';
  import { legal } from '../../shared/scoring.ts';
  import { safeWebUrl } from '../lib/live.ts';
  import PokemonThemePicker from './PokemonThemePicker.svelte';
  import { THEMES } from '../lib/appearance.ts';
  import { store } from '../lib/state.svelte.ts';
  import RoleRulesEditor from './RoleRulesEditor.svelte';
  import LeagueSettings from './LeagueSettings.svelte';
  import NotesPanel from './NotesPanel.svelte';

  let { onResetLayout, betaEnabled, onBetaChange }: {
    onResetLayout: () => void;
    betaEnabled: boolean;
    onBetaChange: (enabled: boolean) => void;
  } = $props();

  const SECTIONS = [
    { id: 'roles', label: 'Roles' },
    { id: 'scoring', label: 'Scoring' },
    { id: 'data', label: 'Data & sources' },
    { id: 'plans', label: 'Plans' },
    { id: 'leagues', label: 'Leagues' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'beta', label: 'Beta' },
  ] as const;
  type Section = (typeof SECTIONS)[number]['id'];

  let dialogEl: HTMLDialogElement | undefined = $state();
  let scrollArea: HTMLDivElement | undefined = $state();
  let section: Section = $state('roles');
  type Pending = Replacement & {
    kind: 'load' | 'import' | 'portable' | 'reset' | 'overwrite' | 'recover';
    raw?: unknown;
    name?: string;
    baseline: string;
    trigger: string;
  };
  let pending = $state.raw<Pending | null>(null);
  let busy = $state(false);
  let exportingBackup = $state(false);
  let restoreBoard = $state(false);
  async function downloadLeagueBackup() {
    exportingBackup = true;
    try { await store.exportFullPlanBackup(); }
    catch (error) { showError(error); }
    finally { exportingBackup = false; }
  }
  let recoveryNotice = $state('');
  let cp = $state.raw<Checkpoint | null>(null);
  let requestId = 0;
  function readRecovery() {
    try {
      cp = readCheckpoint();
    } catch {
      cp = null;
      recoveryNotice = 'Browser recovery storage is unavailable.';
    }
  }
  const currentBackup = () =>
    exportFullBackup(store.draftState, store.savedViews, store.layoutState, store.viewPreferences);
  const baseline = () =>
    JSON.stringify([store.activeLeagueId, store.currentLeague, store.draftState, store.savedViews, store.layoutState, store.viewPreferences]);
  function clearReview() {
    ++requestId;
    pending = null;
    recoveryNotice = '';
    busy = false;
  }
  function cancelReview() {
    const id = pending?.trigger;
    clearReview();
    if (id) void tick().then(() => document.getElementById(id)?.focus());
  }
  async function stage(r: Omit<Pending, 'baseline'>) {
    recoveryNotice = '';
    restoreBoard = false;
    pending = { ...r, baseline: baseline() };
    await tick();
    dialogEl?.querySelector<HTMLElement>('.recovery-title')?.focus();
  }
  function showError(e: unknown) {
    recoveryNotice = e instanceof Error ? e.message : String(e);
  }
  function startRead() {
    clearReview();
    busy = true;
    return requestId;
  }
  function currentRead(id: number) {
    return id === requestId && section === 'plans' && store.dialogs.settings;
  }
  async function reviewRaw(kind: 'load' | 'import' | 'recover', raw: unknown, label: string, trigger: string) {
    if (kind === 'import' && isLeagueBackup(raw)) {
      const imported = store.reviewPortableBackup(raw);
      const { pack } = imported.league;
      const { priced, banned, unpriced } = imported.priceCounts;
      await stage({
        kind: 'portable', raw, trigger, title: 'Import ' + pack.name, action: 'Import as separate league',
        before: store.currentLeague.name + ' stays unchanged.',
        after: describeDraft(imported.state),
        detail: `${pack.coachCount} coaches, ${pack.pointCap} points. ${priced} priced, ${banned} banned and ${unpriced} unpriced forms. ${imported.namedPlans.length} saved plans.`,
        additive: true,
      });
      return;
    }
    const imported = validateRecovery(raw, store.configMeta);
    const rules = imported.state.liveLeagueRules;
    if (kind === 'import' && rules &&
      (rules.pointCap !== store.currentLeague.pointCap || rules.pickCount !== store.currentLeague.pickCount)) {
      throw new Error('Older backup has no prices, and its budget or roster limit does not match ' +
        store.currentLeague.name + '. Import and select the matching league file first.');
    }
    const extras = [
      imported.savedViews ? 'saved Board views' : '',
      imported.viewPreferences || imported.savedViews ? 'view shortcuts' : '',
      imported.layout ? 'panel layout' : '',
    ].filter(Boolean);
    await stage({
      kind,
      raw,
      trigger,
      title: 'Review ' + label,
      action:
        kind === 'recover'
          ? 'Restore recovery copy'
          : kind === 'load'
            ? 'Load this plan'
            : 'Restore this backup',
      before: describeDraft(store.draftState),
      after: describeDraft(imported.state),
      detail:
        (kind === 'import'
          ? 'Older backup: no league name, prices, or eligibility. Import the matching league file and select that league first. Restores into ' + store.currentLeague.name + '.'
          : 'Replaces active picks, plans, roles, and notes.' + (kind === 'load' ? ' Schedule stays.' : '')) +
        (extras.length
          ? ' Also replaces ' + extras.join(', ') + '.'
          : ' Board views and layout stay.'),
    });
  }
  function stageReset() {
    void stage({
      kind: 'reset',
      trigger: 'resetBtn',
      title: 'Reset current draft?',
      action: 'Confirm draft reset',
      before: describeDraft(store.draftState),
      after: describeDraft(defaultState(store.configMeta)),
      detail:
        'Clears active picks, rosters, Flow, roles/rules, filters, notes, and moves. Keeps named plans, Board views, and appearance.',
    });
  }
  async function confirmReview() {
    const p = pending;
    if (!p || busy) return;
    if (p.baseline !== baseline()) {
      pending = null;
      recoveryNotice = 'Active draft changed. Review again.';
      return;
    }
    busy = true;
    try {
      if (p.kind === 'overwrite') {
        const existing = await readPlan(p.name!);
        if (p !== pending || !store.dialogs.settings) return;
        if (JSON.stringify(existing) !== JSON.stringify(p.raw) || p.baseline !== baseline())
          throw new Error('Plan or draft changed. Review again.');
        writeCheckpoint(
          'Before overwriting ' + p.name,
          exportFullBackup(validateRecovery(existing, store.configMeta).state)
        );
        if (!(await store.savePlanNamed(p.name!)))
          throw new Error('Save failed; the recovery copy is available.');
      } else if (p.kind === 'portable') {
        await store.restorePortableBackup(p.raw, restoreBoard);
      } else {
        writeCheckpoint('Before ' + p.action.toLowerCase(), currentBackup());
        if (p.kind === 'reset') store.resetAll();
        else store.importFullPlanBackup(p.raw, p.kind === 'load');
      }
      pending = null;
      recoveryNotice = store.draftSaveFailed
        ? 'Autosave failed. Export to keep changes.'
        : p.kind === 'overwrite'
          ? 'Saved plan replaced. Recovery copy available.'
          : p.kind === 'portable'
            ? 'League imported separately. Existing drafts kept.'
            : 'Updated. Prior draft in Recovery copy.';
      await tick();
      document.getElementById('recoveryNotice')?.focus();
    } catch (e) {
      pending = null;
      showError(e);
    } finally {
      busy = false;
      readRecovery();
      void refreshPlanNames();
    }
  }

  let layoutNotice = $state('');

  function selectSection(next: Section) {
    if (next === section) return;
    section = next;
    clearReview();
    if (scrollArea) scrollArea.scrollTop = 0;
  }

  function handleTabKey(e: KeyboardEvent, index: number) {
    const offset = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const target = offset
      ? (index + offset + SECTIONS.length) % SECTIONS.length
      : e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? SECTIONS.length - 1
          : null;
    if (target == null) return;
    e.preventDefault();
    const next = SECTIONS[target].id;
    selectSection(next);
    dialogEl?.querySelector<HTMLButtonElement>(`#settings-tab-${next}`)?.focus();
  }
  let feedUrl = $state('latest-model.json');
  let feedLoading = $state(false);
  let planName = $state('default');
  let planDiffResult = $state('');
  let savedPlanNames = $state<string[]>([]);

  async function refreshPlanNames() {
    try {
      savedPlanNames = await store.listSavedPlanNames();
    } catch {
      recoveryNotice = 'Could not read the saved plan list.';
    }
  }

  $effect(() => {
    if (!dialogEl) return;
    if (store.dialogs.settings) {
      if (!dialogEl.open) {
        dialogEl.showModal();
        readRecovery();
        void refreshPlanNames();
      }
    } else if (dialogEl.open) {
      dialogEl.close();
    }
  });

  const spriteCount = $derived(Object.keys(store.sprites).length || store.data.filter((r) => r.img).length);
  const itemCount = $derived(Object.keys(store.itemSprites).length || Object.keys(store.items).length);

  const sourceDetails = $derived.by(() => {
    const cbdLegal = store.data.filter((r) => legal(r) && r.la === 1).length;
    const legalTotal = store.data.filter(legal).length;
    const meta = (store.configMeta || {}) as Record<string, unknown>;
    const parts = [`Champions Battle Data resolves ${cbdLegal} of ${legalTotal} draft-legal forms`];

    const overlay = meta.overlay as Record<string, unknown> | undefined;
    if (overlay && typeof overlay === 'object') {
      const ovLabel = overlay.label || overlay.title || overlay.source || overlay.regulation;
      if (ovLabel) parts.push(`Overlay: ${String(ovLabel)}`);
    }

    const ss = meta.smogonSources as Record<string, unknown> | undefined;
    if (ss && typeof ss === 'object') {
      const reg = String(ss.targetRegulation || 'prior');
      const cls = String(ss.evidenceClass || 'prior');
      const srcList = Array.isArray(ss.sources) ? (ss.sources as Array<Record<string, unknown>>) : [];
      const battles = srcList.reduce((acc, s) => Math.max(acc, Number(s?.battles) || 0), 0);
      const smogonDesc = [
        `Smogon (${reg} ${cls})`,
        srcList.length ? `${srcList.length} feeds` : '',
        battles ? `${battles.toLocaleString()} battles` : '',
      ]
        .filter(Boolean)
        .join(', ');
      parts.push(smogonDesc);
    }

    if (Array.isArray(meta.sources) && meta.sources.length) {
      const labels = meta.sources
        .map((s) => {
          const item = s as Record<string, unknown> | null;
          return item?.label || item?.id;
        })
        .filter(Boolean)
        .map(String);
      parts.push(...labels);
    }

    return [...new Set(parts)];
  });

  const competitive = $derived(store.configMeta?.competitiveRefresh as import('../../shared/types.ts').PublicCompetitiveRefresh | undefined);

  const championsCredit = $derived.by(() => {
    const meta = (store.configMeta || {}) as {
      sourcesConfig?: { championsBattleData?: Record<string, unknown> };
    };
    const cbd = meta.sourcesConfig?.championsBattleData;
    const attribution = cbd && typeof cbd.attribution === 'string' ? cbd.attribution : '';
    if (!attribution) return null;
    return { attribution, termsUrl: safeWebUrl(String(cbd?.termsUrl || '')) };
  });

  async function handleFetchFeed() {
    feedLoading = true;
    try {
      await store.fetchFeedFromUrl(feedUrl);
    } finally {
      feedLoading = false;
    }
  }

  async function handleCatalogFileImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      await store.applyCatalogUpdate(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.showToast(`Catalog import failed: ${msg}`, true);
    } finally {
      input.value = '';
    }
  }

  async function handleBackupImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const id = startRead();
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Backup is larger than 20 MiB.');
      const parsed: unknown = JSON.parse(await file.text());
      if (currentRead(id)) await reviewRaw('import', parsed, file.name, 'backupImport');
    } catch (e) {
      if (currentRead(id)) showError(e);
    } finally {
      if (currentRead(id)) busy = false;
      input.value = '';
    }
  }
  async function handleSavePlan() {
    const name = planName.trim() || 'default';
    const id = startRead();
    try {
      const existing = await readPlan(name);
      if (!currentRead(id)) return;
      if (existing)
        await stage({
          kind: 'overwrite',
          name,
          raw: existing,
          trigger: 'savePlanBtn',
          title: 'Replace saved plan “' + name + '”?',
          action: 'Replace saved plan',
          before: describeDraft(validateRecovery(existing, store.configMeta).state),
          after: describeDraft(store.draftState),
          detail: 'Replaces this saved plan. Active draft stays unchanged.',
        });
      else {
        if (await store.savePlanNamed(name)) recoveryNotice = 'Saved “' + name + '”.';
        else recoveryNotice = 'Plan was not saved.';
        await refreshPlanNames();
      }
    } catch (e) {
      if (currentRead(id)) showError(e);
    } finally {
      if (currentRead(id)) busy = false;
    }
  }
  async function handleLoadPlan() {
    const name = planName.trim() || 'default';
    const id = startRead();
    try {
      const existing = await readPlan(name);
      if (!currentRead(id)) return;
      if (!existing) throw new Error('No saved plan named “' + name + '”.');
      await reviewRaw('load', existing, 'saved plan “' + name + '”', 'loadPlanBtn');
    } catch (e) {
      if (currentRead(id)) showError(e);
    } finally {
      if (currentRead(id)) busy = false;
    }
  }
  function prepareRecovery() {
    try {
      const checkpoint = readCheckpoint();
      if (!checkpoint) throw new Error('No recovery copy on this browser.');
      void reviewRaw('recover', checkpoint.backup, checkpoint.label, 'recoverBtn').catch(showError);
    } catch (e) {
      showError(e);
    }
  }
  async function handleDiffPlan() {
    const name = planName.trim() || 'default';
    planDiffResult = await store.diffPlanNamed(name);
  }
</script>

<dialog
  id="settingsDialog"
  aria-labelledby="settings-title"
  bind:this={dialogEl}
  onclose={() => {
    store.dialogs.settings = false;
    clearReview();
  }}
>
  <div class="dialog-head">
    <span id="settings-title">Planner settings</span>
    <button
      type="button"
      class="btn small"
      onclick={() => {
        store.dialogs.settings = false;
      }}
    >
      Close
    </button>
  </div>

  <div class="settings-tabs" role="tablist" aria-label="Settings sections">
    {#each SECTIONS as tab, i (tab.id)}
      <button
        type="button"
        id="settings-tab-{tab.id}"
        role="tab"
        aria-selected={section === tab.id}
        aria-controls="settings-panel-{tab.id}"
        tabindex={section === tab.id ? 0 : -1}
        onclick={() => selectSection(tab.id)}
        onkeydown={(e) => handleTabKey(e, i)}
      >{tab.label}</button>
    {/each}
  </div>

  <div class="dialog-body settings-body" bind:this={scrollArea}>
    <div id="settings-panel-roles" role="tabpanel" aria-labelledby="settings-tab-roles"
      tabindex="0" hidden={section !== 'roles'}>
      <div class="settings-intro">
        <h2>Role rules</h2>
        <p>Roles for this plan’s Board and roster.</p>
      </div>
      <div class="settings-card">
        <RoleRulesEditor />
      </div>
    </div>

    <div id="settings-panel-scoring" role="tabpanel" aria-labelledby="settings-tab-scoring"
      tabindex="0" hidden={section !== 'scoring'}>
      {#if section === "scoring"}<ScoringSettings />{/if}
    </div>

    <div id="settings-panel-data" role="tabpanel" aria-labelledby="settings-tab-data"
      tabindex="0" hidden={section !== 'data'}>
      <div class="settings-intro">
        <h2>Data &amp; sources</h2>
        <p>Catalog changes keep your draft.</p>
      </div>
      <section class="settings-card">
        <h3>Loaded snapshot</h3>
        <dl id="dataInfo" class="snapshot-grid">
          <div><dt>Pool rows</dt><dd>{store.data.length.toLocaleString()}</dd></div>
          <div><dt>Pokémon sprites</dt><dd>{spriteCount.toLocaleString()}</dd></div>
          <div><dt>Item icons</dt><dd>{itemCount.toLocaleString()}</dd></div>
          <div><dt>Generated</dt><dd>
            {#if /^\d{4}-\d{2}-\d{2}/.test(store.generated)}
              <time datetime={store.generated} title={store.generated}>{store.generated.slice(0, 10)}</time>
            {:else}{store.generated || 'Unknown'}{/if}
          </dd></div>
        </dl>
        <details class="source-details">
          <summary>Source details and credits</summary>
          <ul id="sourcesInfo" class="help">
            {#each sourceDetails as source (source)}
              <li>{source}</li>
            {/each}
          </ul>
          {#if publicProfile}
            <p class="help"><a href="./assets/NOTICES.txt">Data, sprite and font credits</a> ·
              <a href="./assets/LICENSE.md">Software licenses</a></p>
          {/if}
          {#if competitive}
            <p class="help" id="tournament-feed-status">
              {#if competitive.tournament}
                Current tournaments: {competitive.tournament.teams} fully matched teams across
                {competitive.tournament.events} events. Latest event {competitive.tournament.latestEvent}.
                {competitive.tournament.held ? 'Refresh failed; showing last good data.' : 'Checked ' + competitive.tournament.checkedAt.slice(0, 10) + '.'}
                <a href="https://docs.limitlesstcg.com/developer">Limitless</a>
              {:else}Current tournament data unavailable.{/if}
            </p>
            <p class="help" id="daily-public-sample">
              {#if competitive.inGame}
                In-game sample ({competitive.inGame.generated}):
                {competitive.inGame.observations.map((row) => row.id + ' ' + row.summaries.move.name + ' ' + row.summaries.move.pct + '%').join(' · ')}
                {competitive.inGame.held ? 'Refresh failed; showing last good data.' : ''}
              {:else}In-game sample unavailable.{/if}
            </p>
            <p class="help">Past M-C is separate from M-D. It uses the M8 ranked season and {competitive.archiveTournament?.events ?? 0} verified November tournament(s). In-game set samples and the frozen catalog ({competitive.historical}) do not score.</p>
            <p class="help">Ranked ladder positions provided by <a href="https://championsbattledata.com/api_guide">Pokémon Champions Battle Data</a>. No ranked win rates or Mega-form placement estimates.</p>
          {/if}
          {#if championsCredit}
            <p id="championsCredit" class="help">
              {championsCredit.attribution}
              {#if championsCredit.termsUrl}
                · <a href={championsCredit.termsUrl} target="_blank" rel="noopener noreferrer">API rules</a>
              {/if}
            </p>
          {/if}
          {#if !publicProfile}
          <p class="help">
            Offline artwork: Pokémon Showdown battle sprites, exact-form PokeAPI sprites for 13 Champions
            Mega forms, and PokeAPI item icons. Pokémon and item artwork is copyrighted by Nintendo,
            Creatures Inc., GAME FREAK Inc., and/or The Pokémon Company; bundled here for personal offline use.
          </p>
          {/if}
        </details>
      </section>

      <section class="settings-card">
        <h3>Update catalog</h3>
        <p class="help">
          Updates keep picks, planned roster, notes, and roles.
        </p>
        {#if !publicProfile}
        <div class="settings-row">
          <div class="field settings-field">
            <label for="feedUrlInput">Feed URL</label>
            <input id="feedUrlInput" class="input" bind:value={feedUrl}
              placeholder="latest-model.json or URL" />
          </div>
          <button type="button" class="btn small" disabled={feedLoading} onclick={handleFetchFeed}>
            {feedLoading ? 'Updating…' : 'Update from URL'}
          </button>
        </div>
        {/if}
        <div class="field settings-file">
          <label for="dataImport">Import latest-model.json or draft_value_model.json</label>
          <input id="dataImport" type="file" accept="application/json,.json" onchange={handleCatalogFileImport} />
        </div>
      </section>
    </div>

    <div id="settings-panel-plans" role="tabpanel" aria-labelledby="settings-tab-plans"
      tabindex="0" hidden={section !== 'plans'}>
      <div class="settings-intro">
        <h2>Draft plans</h2>
        <p>Manage draft plans.</p>
      </div>
      {#if pending}<ReplacementReview review={pending} {busy} bind:restoreBoard onCancel={cancelReview} onConfirm={confirmReview} />{/if}
      <p class="help recovery-notice" id="recoveryNotice" tabindex="-1" role="status">{recoveryNotice}</p>
      {#if store.draftSaveFailed}<p class="error" role="alert">Autosave failed. Export before closing.</p>{/if}
      <section class="settings-card">
        <h3>Saved plans</h3>
        <div class="settings-row">
          <div class="field settings-field">
            <label for="planNameInput">Plan name</label>
            <input id="planNameInput" class="input" bind:value={planName}
              placeholder="e.g. week1-plan" />
          </div>
          <div class="settings-button-group">
            <button type="button" class="btn small" id="savePlanBtn" disabled={busy} onclick={handleSavePlan}>Save plan</button>
            <button type="button" class="btn small" id="loadPlanBtn" disabled={busy} onclick={handleLoadPlan}>Load plan</button>
            <button type="button" class="btn small" id="diffPlanBtn" onclick={handleDiffPlan}>Compare planning rosters</button>
          </div>
        </div>
        {#if savedPlanNames.length}
          <div class="saved-plans-list">
            <span class="muted">Choose a saved plan:</span>
            {#each savedPlanNames as name (name)}
              <button type="button" class="chip-btn" onclick={() => { planName = name; }}>{name}</button>
            {/each}
          </div>
        {/if}
        <div id="planDiffResult" class="help" aria-live="polite">{planDiffResult}</div>
      </section>

      <section class="settings-card" aria-labelledby="settings-prep-notes">
        <h3 id="settings-prep-notes">Preparation notes</h3>
        <p class="help">Notes stay with this plan.</p>
        <NotesPanel />
      </section>

      <section class="settings-card">
        <h3>Export and backup</h3>
        <p class="help">Backup: league rules, prices, eligibility, draft, schedule, private notes and saved plans.</p>
        <div class="settings-row">
          <button id="exportBtn" type="button" class="btn small" onclick={() => store.exportRosterAsCsv()}>Export roster CSV</button>
          <button id="exportJsonBtn" type="button" class="btn small" disabled={exportingBackup || busy} onclick={downloadLeagueBackup}>
            {exportingBackup ? 'Preparing backup' : 'Export Backup (.json)'}
          </button>
          <div class="field settings-field settings-file">
            <label for="backupImport">Import Backup (.json)</label>
            <input id="backupImport" type="file" accept="application/json,.json" onchange={handleBackupImport} />
          </div>
        </div>
      </section>

      <section class="settings-card">
        <h3>New draft</h3>
        <button id="newDraftBtn" type="button" class="btn"
          onclick={() => { store.dialogs.settings = false; store.dialogs.setup = true; }}>
          Configure a new draft
        </button>
      </section>

      <section class="settings-card">
        <h3>Reset current draft</h3>
        <p class="help">Review what a reset clears.</p>
        <button id="resetBtn" type="button" class="btn small" onclick={stageReset}>Reset current draft</button>
      </section>
      <section class="settings-card">
        <h3>Recovery copy</h3>
        <p class="help">Restores the last active draft or snapshot. Named plans stay. The next replacement overwrites this copy.</p>
        {#if cp}
          <p>{cp.label} · {new Date(cp.backup.exportedAt).toLocaleString()}</p>
          <button id="recoverBtn" type="button" class="btn small" onclick={prepareRecovery}>Review recovery copy</button>
        {:else}<p class="muted">No prior draft saved here.</p>{/if}
      </section>
    </div>

    <div id="settings-panel-leagues" role="tabpanel" aria-labelledby="settings-tab-leagues"
      tabindex="0" hidden={section !== 'leagues'}>
      <LeagueSettings />
    </div>

    <div id="settings-panel-appearance" role="tabpanel" aria-labelledby="settings-tab-appearance"
      tabindex="0" hidden={section !== 'appearance'}>
      <div class="settings-intro">
        <h2>Appearance</h2>
        <p>Browser only. Draft and type colors stay.</p>
      </div>
      <fieldset class="settings-card theme-picker">
        <legend>Theme</legend>
        <div class="theme-options">
          {#each THEMES as theme (theme.id)}
            <label class="theme-choice" class:chosen={store.uiPrefs.theme === theme.id}>
              <input type="radio" name="planner-theme" value={theme.id} checked={store.uiPrefs.theme === theme.id}
                onchange={() => store.setTheme(theme.id)} aria-labelledby={'theme-name-' + theme.id} aria-describedby={'theme-description-' + theme.id} />
              <span class="theme-choice-name" id={'theme-name-' + theme.id}>{theme.name}</span>
              <span class="theme-choice-description" id={'theme-description-' + theme.id}>{theme.description}</span>
              <span class="theme-swatches" aria-hidden="true">
                {#each theme.id === 'system' ? ['midnight', 'daylight'] : [theme.id] as palette (palette)}
                  <span class="theme-preview" data-theme={palette}><i></i><i></i><i></i></span>
                {/each}
              </span>
            </label>
          {/each}
        </div>
        <PokemonThemePicker />
      </fieldset>

      <section class="settings-card">
        <h3>Display effects</h3>
        <p class="help">Static scanlines and glow.</p>
        <div class="settings-button-group crt-setting">
          <button id="crtBtn" type="button" class="btn small"
            aria-pressed={store.uiPrefs.crt} onclick={store.toggleCrt}>CRT display effect</button>
          <span class="muted" aria-hidden="true">{store.uiPrefs.crt ? 'On' : 'Off'}</span>
        </div>
      </section>

      <section class="settings-card">
        <h3>Workspace layout</h3>
        <p class="help">Reset layout and panel widths only.</p>
        <button id="resetLayoutBtn" type="button" class="btn small"
          onclick={() => { onResetLayout(); layoutNotice = 'Default layout restored.'; }}>Reset layout</button>
        <p class="help" role="status">{layoutNotice}</p>
      </section>
    </div>
    <div id="settings-panel-beta" role="tabpanel" aria-labelledby="settings-tab-beta"
      tabindex="0" hidden={section !== 'beta'}>
      <div class="settings-intro">
        <h2>Beta features</h2>
        <p>Try experimental features on this browser.</p>
      </div>
      <section class="settings-card">
        <label>
          <input type="checkbox" checked={betaEnabled} onchange={event => onBetaChange(event.currentTarget.checked)}
            aria-describedby="beta-setting-help" />
          Enable beta mode
        </label>
        <p id="beta-setting-help" class="help">Shows the Live Notes [Beta] and Type Chart Test [Beta] workspace tabs. Your entries and quiz score are stored in this browser.</p>
      </section>
    </div>
  </div>

  <div class="dialog-actions">
    <button
      type="button"
      class="btn primary"
      onclick={() => {
        store.dialogs.settings = false;
      }}
    >
      Done
    </button>
  </div>
</dialog>

<style>
  #settingsDialog {
    --dialog-width: 76rem;
    height: min(51rem, calc(100dvh - 2 * var(--dialog-gutter)));
    min-height: 0;
    overflow: hidden;
  }
  #settingsDialog[open] {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 8px clamp(10px, 2vw, 20px);
    border-bottom: 1px solid var(--line2);
    background: var(--panel2);
  }
  .settings-tabs button {
    min-height: 35px;
    padding: 5px clamp(9px, 1.5vw, 18px);
    border: 1px solid transparent;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .settings-tabs button[aria-selected='true'] {
    border-color: var(--line2);
    box-shadow: inset 0 -2px var(--sel);
    color: var(--sel);
    background: var(--panel);
  }
  .settings-tabs button:hover { border-color: var(--grid); }
  .settings-tabs button:focus-visible { outline: 2px solid var(--sel); outline-offset: -2px; }
  .settings-body {
    overflow-y: auto;
    padding: 18px clamp(11px, 3vw, 24px);
    scrollbar-gutter: stable;
  }
  .settings-intro { margin-bottom: 16px; }
  .settings-intro h2, .settings-card h3 { margin: 0 0 6px; }
  .settings-intro h2 { font-size: 1.15rem; color: var(--sel); }
  .settings-intro p { margin: 0; line-height: 1.45; color: var(--muted); }
  .settings-card {
    min-width: 0;
    padding: clamp(9px, 2vw, 14px);
    margin-bottom: 12px;
    border: 1px solid var(--line2);
    background: var(--panel2);
  }
  .settings-card:last-child { margin-bottom: 0; }
  .recovery-notice { grid-column:1/-1; margin:.2rem 0; }
  .recovery-notice:empty { display:none; }
  .theme-picker { margin-inline: 0; }
  .theme-picker legend { padding-inline: 5px; color: var(--sel); }
  .theme-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: 9px; }
  .theme-choice {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-content: start;
    align-items: center;
    gap: 6px 8px;
    min-width: 0;
    padding: 10px;
    background: var(--panel);
    border: 1px solid var(--line2);
    cursor: pointer;
  }
  .theme-choice input { margin: 0; }
  .theme-choice.chosen { border-color: var(--sel); }
  .theme-choice.chosen .theme-choice-name { color: var(--sel); }
  .theme-choice-description, .theme-swatches { grid-column: 1 / -1; }
  .theme-choice-description { color: var(--muted); line-height: 1.35; overflow-wrap: anywhere; }
  .theme-swatches { display: flex; gap: 4px; min-width: 0; }
  .theme-preview { display: flex; flex: 1; gap: 5px; align-items: center; min-width: 0; padding: 6px; border: 1px solid var(--line2); background: var(--bg); }
  .theme-preview i { display: block; width: 22%; height: 10px; background: var(--accent); }
  .theme-preview i + i { background: var(--text); }
  .theme-preview i + i + i { background: var(--sel); }
  @media (min-width: 900px) {
    .settings-body [role="tabpanel"]:not([hidden]) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: start; }
    .settings-intro, .theme-picker, #settings-panel-roles .settings-card, #settings-panel-scoring > :global(.rank-workbench) { grid-column: 1 / -1; }
    .settings-body .settings-card, .settings-intro { margin-bottom: 0; }
  }
  #settings-panel-appearance [role='status']:empty { display: none; }
  .settings-card :global(#planRoles > h3) { margin-top: 0; }
  .settings-card :global(#planningNotes) { width: 100%; min-height: 112px; resize: vertical; }
  .snapshot-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 9px;
    margin: 12px 0;
  }
  .snapshot-grid div { padding: 7px; border: 1px solid var(--line2); }
  .snapshot-grid dt { color: var(--muted); }
  .snapshot-grid dd { margin: 4px 0 0; overflow-wrap: anywhere; }
  .source-details { padding-top: 7px; border-top: 1px solid var(--line2); }
  .source-details summary { cursor: pointer; }
  .source-details ul { padding-left: 18px; line-height: 1.45; }
  .settings-row, .saved-plans-list, .settings-button-group { display: flex; gap: 8px; flex-wrap: wrap; }
  .crt-setting { align-items: center; }
  .settings-row { align-items: flex-end; margin-top: 8px; }
  .settings-field { flex: 1 1 170px; min-width: 0; }
  .settings-file { margin-top: 10px; }
  .settings-file input { max-width: 100%; }
  .saved-plans-list { align-items: center; margin-top: 9px; }
  #planDiffResult:not(:empty) { margin-top: 9px; overflow-wrap: anywhere; }
  @media (max-width: 550px) {
    .settings-tabs { gap: 2px; }
    .settings-tabs button { padding-inline: 6px; font-size: 0.85rem; }
  }
</style>
