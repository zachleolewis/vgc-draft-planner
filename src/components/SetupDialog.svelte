<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { setupSeatNames } from '../lib/draftTurns.ts';
  import { describeDraft, setupCount, writeCheckpoint, type Replacement } from '../lib/draftRecovery.ts';
  import { exportFullBackup } from '../lib/migrate.ts';
  import ReplacementReview from './ReplacementReview.svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { store } from '../lib/state.svelte.ts';

  let dialogEl: HTMLDialogElement | undefined = $state();
  let coachCount = $state(0);
  let userPosition = $state(1);
  let coachNames = $state<string[]>([]);
  let setupError = $state('');

  let pending = $state.raw<{ names: string[]; position: number; baseline: string; review: Replacement } | null>(
    null
  );
  const hasExisting = $derived(
    store.draftState.mode === 'live' ||
      store.turnCursor > 0 ||
      store.draftState.transactions.length > 0 ||
      store.draftState.battleSix.length > 0
  );
  const order = $derived(setupSeatNames(coachNames, userPosition - 1));
  const previewSeats = $derived(order.length <= 16 || userPosition <= 16
    ? order.slice(0, 16).map((name, index) => ({ name, index }))
    : [...order.slice(0, 15).map((name, index) => ({ name, index })), {name: order[userPosition - 1], index: userPosition - 1}]);
  function cancelReview() {
    pending = null;
    void tick().then(() => document.getElementById('startReview')?.focus());
  }
  function confirmStart() {
    const p = pending;
    if (!p) return;
    if (p.baseline !== JSON.stringify(store.draftState)) {
      pending = null;
      setupError = 'Draft changed. Review setup again.';
      return;
    }
    try {
      writeCheckpoint(
        'Before starting a replacement draft',
        exportFullBackup(store.draftState, store.savedViews, store.layoutState, store.viewPreferences)
      );
    } catch {
      setupError = 'Backup failed. Draft unchanged.';
      pending = null;
      return;
    }
    pending = null;
    store.startLiveDraft(p.names, p.position);
  }
  function buildCoachNames(count: number, currentNames: string[] = []): string[] {
    const safeCount = Math.max(
      2,
      Math.min(999, Number.isInteger(count) ? count : setupCount(0, store.configMeta))
    );
    return Array.from({ length: safeCount }, (_, i) => currentNames[i] ?? '');

  }

  $effect(() => {
    if (!dialogEl) return;
    if (store.dialogs.setup && !dialogEl.open) {
      untrack(() => {
        const count = setupCount(store.draftState.coaches.length, store.configMeta);
        coachCount = count;
        userPosition = (store.draftState.userIndex || 0) + 1;
        coachNames = buildCoachNames(count, store.draftState.coaches.map(({name}, index) =>
          name === (index === store.draftState.userIndex ? 'You' : 'Coach ' + (index + 1)) ? '' : name));
        setupError = '';
        pending = null;
        dialogEl?.showModal();
      });
    } else if (!store.dialogs.setup && dialogEl.open) {
      dialogEl.close();
    }
  });

  const clampedCount = $derived(
    Number.isInteger(coachCount) && coachCount >= 2 && coachCount <= 999
      ? coachCount
      : Math.max(2, Math.min(999, Math.round(coachCount) || 2))
  );

  function handleCountChange(e: Event) {
    const raw = Number((e.currentTarget as HTMLInputElement).value);
    coachCount = raw;
    const nextCount =
      Number.isInteger(raw) && raw >= 2 && raw <= 999 ? raw : Math.max(2, Math.min(999, Math.round(raw) || 2));
    coachNames = buildCoachNames(nextCount, coachNames);
    if (userPosition > nextCount) userPosition = nextCount;
    if (userPosition < 1) userPosition = 1;
  }

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const count = Number(coachCount);
    const position = Number(userPosition) - 1;
    if (!Number.isInteger(count) || count < 2 || count > 999) {
      setupError = 'Enter a coach count from 2 to 999.';
      return;
    }
    if (!Number.isInteger(position) || position < 0 || position >= count) {
      setupError = 'Choose a valid draft position.';
      return;
    }
    if (coachNames.length !== count) {
      setupError = 'Coach list changed. Reopen Setup.';
      return;
    }
    const clean = setupSeatNames(coachNames, position);
    if (new SvelteSet(clean.map((n) => n.toLowerCase())).size !== clean.length) {
      setupError = 'Coach names must be unique.';
      return;
    }
    setupError = '';
    if (hasExisting) {
      pending = {
        names: clean,
        position,
        baseline: JSON.stringify(store.draftState),
        review: {
          title: 'Replace current draft?',
          action: 'Start replacement draft',
          before: describeDraft(store.draftState),
          after:
            'Live draft · ' + clean.length + ' coaches · your seat ' + (position + 1) + ' · 0 recorded picks',
          detail:
            'Replaces coach order; clears picks, history, moves, and Battle Six. Keeps plan, roles, Flow, and notes.',
        },
      };
      void tick().then(() => dialogEl?.querySelector<HTMLElement>('.recovery-title')?.focus());
    } else store.startLiveDraft(clean, position);
  }
</script>

<dialog
  id="setupDialog"
  aria-labelledby="setup-title"
  bind:this={dialogEl}
  onclose={() => {
    store.dialogs.setup = false;
  }}
>
  <form id="setupForm" onsubmit={handleSubmit}>
    <div class="dialog-head">
      <span id="setup-title">Set up snake draft</span>
      <button
        type="button"
        class="btn small"
        onclick={() => {
          store.dialogs.setup = false;
        }}
      >
        Close
      </button>
    </div>

    <div class="dialog-body">
      <p class="help">
        {store.pointCap} points per coach · {store.currentLeague.minPickCount && store.currentLeague.minPickCount < store.pickCount ? store.currentLeague.minPickCount + '–' : ''}{store.pickCount} picks
      </p>

      {#if pending}<ReplacementReview review={pending.review} onCancel={cancelReview} onConfirm={confirmStart} />{:else}
      <div class="setup-fields">
      <div class="field">
        <label for="coachCount">Number of coaches (2–999)</label>
        <input
          id="coachCount"
          class="input"
          type="number"
          min="2"
          max="999"
          step="1"
          value={coachCount}
          onchange={handleCountChange}
          oninput={handleCountChange}
        />
      </div>

      <div class="field">
        <label for="userPosition">Your draft position</label>
        <select id="userPosition" bind:value={userPosition}>
          {#each Array.from({ length: clampedCount }, (_, i) => i + 1) as pos (pos)}
            <option value={pos}>{pos}</option>
          {/each}
        </select>
      </div>

      </div>
      <fieldset class="coach-field">
        <legend>Coach names in pick order</legend>
        <div id="coachInputs" class="coach-inputs">
          {#each coachNames as _name, i (i)}
            <label class="coach-seat" class:own-seat={i === userPosition - 1}>
              <span class="seat-heading">Seat {i + 1}{#if i === userPosition - 1}<strong>You</strong>{/if}</span>
              <input class="input coach-name" data-index={i} bind:value={coachNames[i]}
                aria-label={'Seat ' + (i + 1) + (i === userPosition - 1 ? ', your coach name' : ' coach name')}
                placeholder={'Coach ' + (i + 1)} />
            </label>
          {/each}
        </div>
      </fieldset>

      <section class="order-preview" aria-label="Snake order preview">
        <strong>Round 1 order</strong>
        <ol>{#each previewSeats as seat (seat.index)}<li value={seat.index + 1} class:own-preview={seat.index === userPosition - 1}>{seat.name}{seat.index === userPosition - 1 ? ' (you)' : ''}</li>{/each}</ol>
        {#if order.length>16}<span>… and {order.length-16} more</span>{/if}
        <p class="help">Snake order. Your first two picks: {userPosition} and {2*clampedCount-userPosition+1}.</p>
      </section>{/if}
      <div id="setupError" class="error" role="alert">{setupError}</div>
    </div>

    <div class="dialog-actions">
      {#if !pending}<button id="startReview" type="submit" class="btn primary">{hasExisting?'Review replacement':'Start draft'}</button>{/if}
    </div>
  </form>
</dialog>

<style>
  #setupDialog { --dialog-width: 62rem; }
  .setup-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: 12px; margin-top: 16px; }
  .setup-fields input, .setup-fields select { width: 100%; min-width: 0; }
  .order-preview {margin-top:12px;padding:8px;border:1px solid var(--line2);}
  .order-preview ol {padding-left:2.5em;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:2px 2em;}
  .order-preview li {overflow-wrap:anywhere;}
  .coach-field { margin: 18px 0 0; padding: 0; border: 0; min-width: 0; }
  .coach-field legend { margin-bottom: 7px; }
  .coach-seat { min-width: 0; display: grid; gap: 3px; padding: 4px; border: 1px solid transparent; }
  .seat-heading { display: flex; flex-wrap: wrap; gap: .35rem; }
  .own-seat { border-color: var(--accent); background: var(--surface-selected, var(--panel2)); }
  .own-seat strong, .own-preview { font-weight: 700; color: var(--accent); }
</style>
