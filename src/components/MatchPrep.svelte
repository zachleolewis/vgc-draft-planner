<script lang="ts">
  import { tick } from 'svelte';
  import type { ScheduledMatch } from '../../shared/types.ts';
  import { linkedMatchCoach, localMatchFields, MATCH_NAME_LIMIT, MATCH_NOTES_LIMIT, matchDateText,
    nextMatch, nextOpenWeek, scheduledMatchOrder, type MatchInput } from '../lib/matchSchedule.ts';
  import { store } from '../lib/state.svelte.ts';
  import { isDrafteonSchedulePaste, parseDrafteonSchedulePaste, parseMatchPaste } from '../lib/matchSchedule.ts';
  import SpriteIcon from './SpriteIcon.svelte';

  let { onOpenNotebook }: { onOpenNotebook?: (id: string) => void } = $props();

  const manual = '__manual__';
  let selectedId = $state('');
  let area = $state<HTMLElement>();
  let startButton = $state<HTMLButtonElement>();
  let weekField = $state<HTMLInputElement>();
  let now = $state(new Date());
  let edit = $state<{ id: string | null; choice: string; input: MatchInput } | null>(null);
  let pasteOpen = $state(false);
  let clipboardText = $state('');
  let reviewing = $state(false);
  let pasteRows = $state<{ key: number; sourceName: string; input: MatchInput }[]>([]);
  let drafteonUser = $state('');
  let missingWeeks = $state<number[]>([]);
  const isDrafteon = $derived(isDrafteonSchedulePaste(clipboardText));
  const pasteReview = $derived(store.previewSchedulePaste(pasteRows.map(row=>row.input)));
  const invalidRows = $derived(pasteReview.filter(row=>row.error).length);
  let pasteArea = $state<HTMLTextAreaElement>();
  let confirmRemove = $state(false);
  let error = $state('');
  let update = $state('');

  const schedule = $derived([...store.draftState.schedule].sort(scheduledMatchOrder));
  const upcoming = $derived(schedule.filter(m => !m.played));
  const played = $derived(schedule.filter(m => m.played));
  const next = $derived(nextMatch(upcoming, now));
  const selected = $derived(schedule.find(m => m.id === selectedId) ?? next ?? upcoming[0] ?? played.at(-1));
  const myId = $derived(store.userCoach?.id);
  const coaches = $derived(store.draftState.coaches.filter(c => c.id !== myId));
  const opponent = $derived(selected ? linkedMatchCoach(selected,store.draftState.coaches,myId) : undefined);
  const myRoster = $derived(selected?.rosters?.mine ?? store.userRoster);
  const opponentRoster = $derived(selected?.rosters?.opponent ?? (opponent ? store.rosters[opponent.id] ?? [] : []));
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_',' ');

  $effect(() => {
    const timer = setInterval(() => { now = new Date(); }, 60000);
    return () => clearInterval(timer);
  });

  async function focusPanel() {
    await tick();
    area?.focus();
  }

  function selectMatch(id: string) {
    selectedId = id;
    edit = null;
    confirmRemove = false;
    error = '';
    void focusPanel();
  }

  function openPaste() {
    edit = null;
    pasteOpen = true;
    clipboardText = '';
    pasteRows = [];
    missingWeeks = [];
    reviewing = false;
    drafteonUser = store.userCoach?.name ?? '';
    confirmRemove = false;
    error = '';
    void tick().then(() => pasteArea?.focus());
  }

  function previewPaste(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    try {
      const result = isDrafteon ? parseDrafteonSchedulePaste(clipboardText,drafteonUser) :
        {inputs:parseMatchPaste(clipboardText),missingWeeks:[]};
      pasteRows = result.inputs.map((input,key)=>{
        const coach=linkedMatchCoach(input,store.draftState.coaches,myId);
        return {key,sourceName:input.opponentName,input:{...input,opponentId:coach?.id ?? null}};
      });
      missingWeeks = result.missingWeeks;
      reviewing = true;
      void tick().then(() => document.getElementById('prep-paste-review-heading')?.focus());
    } catch (cause) { error = (cause as Error).message; }
  }

  function savePaste(event: SubmitEvent) {
    event.preventDefault();
    if (!pasteRows.length || invalidRows) return;
    try {
      const ids = store.addScheduledMatches(pasteRows.map(row=>row.input));
      selectedId = ids[0];
      update = ids.length + ' matches added.';
      pasteOpen = false;
      pasteRows = [];
      reviewing = false;
      void focusPanel();
    } catch (cause) { error = (cause as Error).message; }
  }

  function openEditor(match?: ScheduledMatch, focus: 'week' | 'opponent' = 'week') {
    confirmRemove = false;
    error = '';
    const coach = match && linkedMatchCoach(match,store.draftState.coaches,myId);
    const when = match?.startsAt ? localMatchFields(new Date(match.startsAt)) : {date:match?.date ?? '',time:''};
    edit = {id:match?.id ?? null, choice:coach?.id ?? (match || !coaches.length ? manual : ''),
      input:{week:match?.week ?? nextOpenWeek(schedule),opponentId:coach?.id ?? null,
        opponentName:match?.opponentName ?? '',...when,notes:match?.notes ?? ''}};
    void tick().then(() => {
      if (focus === 'week') weekField?.focus();
      else document.getElementById(edit?.choice === manual ? 'prep-opponent-name' : 'prep-opponent-choice')?.focus();
    });
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!edit) return;
    error = '';
    if (!edit.choice) { error = 'Choose an opponent.'; return; }
    try {
      const again = event.submitter?.getAttribute('value') === 'again';
      selectedId = store.saveScheduledMatch({...edit.input,time:edit.input.date ? edit.input.time : '',opponentId:edit.choice === manual ? null : edit.choice},edit.id ?? undefined);
      update = edit.id ? 'Match updated.' : 'Match added.';
      if (again) openEditor(undefined,'opponent');
      else { edit = null; void focusPanel(); }
    } catch (cause) { error = (cause as Error).message; }
  }

  function remove(match: ScheduledMatch) {
    try {
      store.removeScheduledMatch(match.id);
      update = 'Match removed.';
      confirmRemove = false;
      selectedId = '';
      void tick().then(() => { if (schedule.length) area?.focus(); else startButton?.focus(); });
    } catch (cause) { error = (cause as Error).message; }
  }

  function setPlayed(match: ScheduledMatch, value: boolean) {
    try {
      store.setScheduledMatchPlayed(match.id,value);
      selectedId = match.id;
      update = value ? 'Match marked played.' : 'Match moved back to upcoming.';
      error = '';
    } catch (cause) { error = (cause as Error).message; }
  }
</script>

<section class="match-prep" aria-labelledby="match-prep-title">
  <header class="prep-head">
    <div>
      <p class="eyebrow">{store.currentLeague.name}</p>
      <h2 id="match-prep-title">Match Prep</h2>
    </div>
    <div class="prep-actions">
      <button class="btn" type="button" disabled={Boolean(edit) || pasteOpen} onclick={openPaste}>Paste schedule</button>
      <button class="btn primary" type="button" disabled={Boolean(edit) || pasteOpen} bind:this={startButton} onclick={() => openEditor()}>Add match</button>
    </div>
  </header>
  <p class="sr-only" role="status">{update}</p>

  {#if !schedule.length && !edit && !pasteOpen}
    <section class="empty-state" aria-label="Schedule empty">
      <h3>No matches scheduled</h3>
      <p>Add a week and an opponent. You can set the date and time later.</p>
      <button class="btn" type="button" onclick={() => openEditor()}>Add first match</button>
    </section>
  {:else}
    <div class="prep-grid">
      <aside class="fixture-list" aria-label="Match schedule">
        {#if next}
          <button type="button" class="next-match" disabled={Boolean(edit) || pasteOpen} aria-label={'Open next match, week ' + next.week + ', ' + next.opponentName} aria-describedby="prep-next-date"
            onclick={() => selectMatch(next.id)}>
            <span class="eyebrow">Next up · Week {next.week}</span>
            <strong>{next.opponentName}</strong>
            <span id="prep-next-date" class="muted">{matchDateText(next)}</span>
          </button>
        {/if}
        <section aria-label="Upcoming matches">
          <h3>Upcoming <span class="muted">{upcoming.length}</span></h3>
          {#if upcoming.length}
            <ul>
              {#each upcoming as match (match.id)}
                {@render fixture(match)}
              {/each}
            </ul>
          {:else}<p class="muted">No upcoming matches.</p>{/if}
        </section>
        {#if played.length}
          <section aria-label="Played matches">
            <h3>Played <span class="muted">{played.length}</span></h3>
            <ul>{#each [...played].reverse() as match (match.id)}{@render fixture(match)}{/each}</ul>
          </section>
        {/if}
      </aside>

      <section class="match-detail" aria-labelledby="prep-detail-title" bind:this={area} tabindex="-1">
        {#if pasteOpen}
          <h3 id="prep-detail-title">Paste schedule</h3>
          <form onsubmit={reviewing ? savePaste : previewPaste}>
            {#if !reviewing}
              <label class="field">Schedule rows
                <textarea rows="5" maxlength="300000" bind:this={pasteArea} bind:value={clipboardText}
                  aria-describedby="prep-paste-hint" oninput={() => {error='';}}></textarea>
              </label>
              <p id="prep-paste-hint" class="muted">Paste spreadsheet columns (Week, Opponent, optional YYYY-MM-DD date and local 24-hour time) or Drafteon tables with username links and Week headings.</p>
              {#if isDrafteon}
                <label class="field">Your Drafteon username
                  <input type="text" maxlength="80" bind:value={drafteonUser} />
                </label>
              {/if}
            {:else}
              <h4 id="prep-paste-review-heading" tabindex="-1">Review and edit matches</h4>
              <p class="muted">Choose a coach to load their roster. Exact name matches are preselected; unlinked names can still be saved.</p>
              {#if missingWeeks.length}
                <p class="paste-warning">Not in this paste: {missingWeeks.length === 1 ? 'Week' : 'Weeks'} {missingWeeks.join(', ')}. Only matched rows below can be imported.</p>
              {/if}
              <p role="status">{invalidRows ? invalidRows + ' to fix before saving.' :
                pasteRows.length ? pasteRows.length + (pasteRows.length===1 ? ' match ready to add.' : ' matches ready to add.') : 'No matches left to add.'}</p>
              {#each pasteRows as row, index (row.key)}
                <fieldset class="paste-row">
                  <legend>Match {index+1} · {row.sourceName}</legend>
                  <div class="paste-row-fields">
                    <label class="field">Week
                      <input type="number" min="1" max="999" step="1" bind:value={row.input.week} aria-label={'Week for pasted match ' + (index+1)} />
                    </label>
                    <label class="field">Link to coach
                      <select value={row.input.opponentId ?? ''} aria-label={'Coach for pasted match ' + (index+1)}
                        onchange={(event)=>{row.input.opponentId=event.currentTarget.value || null;}}>
                        <option value="">Use opponent name</option>
                        {#each coaches as coach (coach.id)}<option value={coach.id}>{coach.name}</option>{/each}
                      </select>
                    </label>
                    {#if !row.input.opponentId}
                      <label class="field">Opponent name
                        <input type="text" maxlength={MATCH_NAME_LIMIT} bind:value={row.input.opponentName}
                          aria-label={'Opponent name for pasted match ' + (index+1)} />
                      </label>
                    {/if}
                    <details class="paste-when" open={Boolean(row.input.date)}>
                      <summary>Date and time{row.input.date ? ': ' + row.input.date : ''}</summary>
                      <div class="match-fields">
                        <label class="field">Date
                          <input type="date" bind:value={row.input.date} aria-label={'Date for pasted match ' + (index+1)}
                            onchange={() => {if (!row.input.date) row.input.time='';}} />
                        </label>
                        <label class="field">Time
                          <input type="time" bind:value={row.input.time} disabled={!row.input.date}
                            aria-label={'Time for pasted match ' + (index+1)} />
                        </label>
                      </div>
                    </details>
                  </div>
                  {#if pasteReview[index]?.error}<p role="alert" class="error">{pasteReview[index]?.error}</p>
                  {:else}<p class="muted">{pasteReview[index]?.match?.opponentId ? 'Roster linked' : 'Roster not linked'}</p>{/if}
                  <button type="button" class="btn small" aria-label={'Remove pasted match ' + (index+1)}
                    onclick={() => {pasteRows=pasteRows.filter(other=>other.key!==row.key);}}>Remove row</button>
                </fieldset>
              {/each}
            {/if}
            {#if error}<p role="alert" class="error">{error}</p>{/if}
            <div class="prep-actions">
              {#if reviewing}
                <button type="submit" class="btn primary" disabled={!pasteRows.length || Boolean(invalidRows)}>Add {pasteRows.length} {pasteRows.length === 1 ? 'match' : 'matches'}</button>
                <button type="button" class="btn" onclick={() => {reviewing=false;error='';void tick().then(()=>pasteArea?.focus());}}>Back to pasted text</button>
              {:else}<button type="submit" class="btn primary" disabled={!clipboardText.trim()}>Review schedule</button>{/if}
              <button type="button" class="btn" onclick={() => {pasteOpen=false; error=''; void tick().then(() => startButton?.focus());}}>Cancel</button>
            </div>
          </form>
        {:else if edit}
          <h3 id="prep-detail-title">{edit.id ? 'Edit match' : 'Add match'}</h3>
          <form onsubmit={save}>
            <div class="match-fields">
              <label class="field">Week
                <input type="number" min="1" max="999" step="1" required bind:value={edit.input.week} bind:this={weekField} />
              </label>
              <label class="field" for="prep-opponent-choice">Opponent
                <select id="prep-opponent-choice" bind:value={edit.choice} required>
                  <option value="">Choose a coach</option>
                  {#each coaches as coach (coach.id)}<option value={coach.id}>{coach.name}</option>{/each}
                  <option value={manual}>Enter a name</option>
                </select>
              </label>
              {#if edit.choice === manual}
                <label class="field wide">Opponent name
                  <input id="prep-opponent-name" type="text" required maxlength={MATCH_NAME_LIMIT} bind:value={edit.input.opponentName} />
                </label>
              {/if}
              <label class="field">Match date <span class="muted">optional</span>
                <input type="date" bind:value={edit.input.date} />
              </label>
              <label class="field">Start time <span class="muted">optional</span>
                <input type="time" bind:value={edit.input.time} disabled={!edit.input.date} aria-describedby="prep-time-hint" />
              </label>
            </div>
            <p id="prep-time-hint" class="muted">Times use your device’s time zone: {timezone}.</p>
            <label class="field">Match notes <span class="muted">optional</span>
              <textarea rows="3" maxlength={MATCH_NOTES_LIMIT} bind:value={edit.input.notes}></textarea>
            </label>
            {#if error}<p role="alert" class="error">{error}</p>{/if}
            <div class="prep-actions">
              <button type="submit" class="btn primary">Save match</button>
              {#if !edit.id}<button type="submit" value="again" class="btn">Save and add another</button>{/if}
              <button type="button" class="btn" onclick={() => {edit=null; error=''; void tick().then(() => startButton?.focus());}}>Cancel</button>
            </div>
          </form>
        {:else if selected}
          <p class="eyebrow">Week {selected.week}{selected.played ? ' · Played' : ''}</p>
          <h3 id="prep-detail-title">vs {selected.opponentName}</h3>
          <p class="fixture-time">{matchDateText(selected)}</p>
          <div class="prep-actions">
            {#if onOpenNotebook}
              <button type="button" class="btn small" onclick={() => onOpenNotebook?.(selected.id)}>Open in Live Notes</button>
            {/if}
            <button type="button" class="btn small" onclick={() => openEditor(selected)}>Edit match</button>
            <button type="button" class="btn small" onclick={() => setPlayed(selected, !selected.played)}>
              {selected.played ? 'Mark upcoming' : 'Mark played'}
            </button>
            <button type="button" class="btn small" aria-expanded={confirmRemove} onclick={() => {confirmRemove=!confirmRemove; error='';}}>Remove match</button>
          </div>
          {#if confirmRemove}
            <div class="remove-confirm">
              <p>Remove Week {selected.week} vs {selected.opponentName} and its notes?</p>
              <div class="prep-actions">
                <button type="button" class="btn small" onclick={() => remove(selected)}>Yes, remove</button>
                <button type="button" class="btn small" onclick={() => {confirmRemove=false; error='';}}>Keep match</button>
              </div>
            </div>
          {/if}
          {#if error}<p role="alert" class="error">{error}</p>{/if}
          {#if selected.notes}
            <section class="match-notes" aria-label="Match notes">
              <h4>Notes</h4>
              <p>{selected.notes}</p>
            </section>
          {/if}
          <section class="roster-section" aria-label="Match rosters">
            <h4>{selected.rosters ? 'Rosters when marked played' : 'Current rosters'}</h4>
            <div class="match-rosters">
              <section aria-label="Your roster">
                <h5>{store.userCoach?.name ?? 'Your roster'}</h5>
                {@render roster(myRoster, 'No roster recorded yet.')}
              </section>
              <section aria-label="Opponent roster">
                <h5>{opponent?.name ?? selected.opponentName}</h5>
                {@render roster(opponentRoster, opponent || selected.rosters ? 'No roster recorded for this match.' : 'Roster not linked. Edit the match to choose a saved coach.')}
              </section>
            </div>
          </section>
        {/if}
      </section>
    </div>
  {/if}
</section>

{#snippet fixture(match: ScheduledMatch)}
  <li>
    <button type="button" class="fixture" disabled={Boolean(edit) || pasteOpen} aria-current={selected?.id===match.id ? 'true' : undefined}
      aria-label={'Week ' + match.week + ', ' + match.opponentName} aria-describedby={'prep-date-' + match.id}
      onclick={() => selectMatch(match.id)}>
      <span class="fixture-week">W{match.week}</span>
      <span><strong>{match.opponentName}</strong><span class="muted" id={'prep-date-' + match.id}>{matchDateText(match)}</span></span>
    </button>
  </li>
{/snippet}

{#snippet roster(ids: string[], empty: string)}
  {#if ids.length}
    <ul class="match-mons">
      {#each ids as id (id)}
        {@const row = store.dataById.get(id)}
        <li>{#if row}<SpriteIcon {row} compact lazy />{/if}<span>{row?.n ?? id}</span></li>
      {/each}
    </ul>
  {:else}<p class="muted">{empty}</p>{/if}
{/snippet}

<style>
  .match-prep { max-width: 78rem; margin-inline: auto; min-width: 0; overflow-wrap: anywhere; }
  .prep-head, .prep-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  .prep-head { justify-content: space-between; margin-bottom: .8rem; }
  h2, h3, h4, h5, p { margin: 0; }
  h2 { font-size: clamp(1.25rem, 1rem + 1vw, 1.8rem); }
  .eyebrow { color: var(--accent2); font-size: var(--fs-sm); }
  .empty-state, .fixture-list, .match-detail { border: 1px solid var(--line2); padding: clamp(.55rem, 2vw, 1rem); min-width: 0; }
  .empty-state, .fixture-list { display: grid; gap: .7rem; align-content: start; }
  .empty-state button { justify-self: start; }
  .prep-grid { display: grid; grid-template-columns: minmax(12rem, 1fr) minmax(0, 2.15fr); align-items: start; gap: .65rem; }
  .fixture-list h3, .match-detail form { margin-top: .35rem; }
  .fixture-list h3 { font-size: 1rem; margin-bottom: .25rem; }
  .fixture-list ul, .match-mons { list-style: none; margin: 0; padding: 0; }
  .fixture-list ul { display: grid; gap: .25rem; }
  .next-match, .fixture { width: 100%; min-width: 0; padding: .45rem; border: 1px solid var(--line2); text-align: start; color: var(--text); background: var(--surface-inset); cursor: pointer; overflow-wrap: anywhere; }
  .next-match { display: grid; gap: .25rem; border-color: var(--accent2); }
  .fixture { display: grid; grid-template-columns: 3ch minmax(0,1fr); align-items: start; gap: .5rem; }
  .fixture-week { color: var(--accent2); }
  .fixture .muted { display: block; margin-top: .15rem; }
  .fixture[aria-current='true'] { background: var(--surface-selected); border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); }
  .match-detail { scroll-margin-top: calc(var(--planner-chrome, 9rem) + .7rem); display: grid; gap: .5rem; }
  .match-detail:focus-visible, .fixture:focus-visible, .next-match:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  form { display: grid; gap: .6rem; min-width: 0; }
  .match-fields, .match-rosters { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,13rem),1fr)); gap: .55rem; }
  .match-fields .wide { grid-column: 1 / -1; }
  .field, input, select, textarea { min-width: 0; max-width: 100%; }
  .field > :is(input,select,textarea) { box-sizing: border-box; width: 100%; }
  textarea { resize: vertical; }
  .match-notes, .roster-section, .remove-confirm { border-top: 1px solid var(--line); padding-top: .55rem; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .paste-row { min-width: 0; border: 1px solid var(--line2); padding: .5rem; display: grid; gap: .4rem; }
  .paste-row > button { justify-self: start; }
  .paste-row-fields { display: grid; grid-template-columns: minmax(4.5rem, .4fr) repeat(2,minmax(min(100%,10rem),1fr)); gap: .5rem; }
  .paste-when { grid-column: 1 / -1; }
  .paste-when summary { cursor: pointer; color: var(--accent2); }
  .paste-warning { border-left: 2px solid var(--accent2); padding-left: .5rem; }
  @media (max-width: 640px) { .paste-row-fields { grid-template-columns: minmax(0, 1fr); } }
  .match-notes p { white-space: pre-wrap; }
  .match-rosters { margin-top: .3rem; }
  .match-rosters > section { min-width: 0; border: 1px solid var(--line2); padding: .4rem; }
  .match-mons li { display: flex; align-items: center; gap: .4rem; min-height: 1.9rem; }
  .fixture-time { color: var(--muted); }
  @media (max-width: 640px) { .prep-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
