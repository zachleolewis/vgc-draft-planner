<script lang="ts">
  import { SvelteDate } from 'svelte/reactivity';
  import { transactionPhase } from '../lib/rosterLedger.ts';
  import { legal } from '../../shared/scoring.ts';
  import { isLeagueMove } from '../lib/rosterLedger.ts';
  import { store } from '../lib/state.svelte.ts';

  let { initialCoach = '' }: { initialCoach?: string } = $props();
  let chosenCoach = $state('');
  const coachId = $derived(chosenCoach || initialCoach || store.userCoach?.id);
  const coachName = (id?: string) => store.draftState.coaches.find(c => c.id === id)?.name ?? 'Coach';
  function selectCoach(event: Event) {
    chosenCoach = (event.currentTarget as HTMLSelectElement).value;
    faDrop = ''; faAdd = ''; tradeCoach = ''; tradeGive = ''; tradeGet = ''; effective = false;
  }
  let nowMs = $state(Date.now());
  let faDrop = $state('');
  let faAdd = $state('');
  let tradeCoach = $state('');
  let tradeGive = $state('');
  let tradeGet = $state('');
  let agreementWeek = $state<number | undefined>(undefined);
  let effective = $state(false);
  const phase = $derived(transactionPhase(store.draftState.completedAt, nowMs));
  const week = $derived(phase === 'season' && effective ? agreementWeek : undefined);
  const free = $derived(store.previewRosterMove({type:'free-agent',coachId,drop:faDrop,add:faAdd}, week, nowMs));
  const trade = $derived(store.previewRosterMove({type:'trade',coachId,partnerId:tradeCoach,give:tradeGive,get:tradeGet}, week, nowMs));

  $effect(() => {
    const id = setInterval(() => {
      nowMs = Date.now();
    }, 30000);
    return () => clearInterval(id);
  });

  const roster = $derived(coachId ? store.rosters[coachId] ?? [] : []);
  const available = $derived(
    store.data
      .filter(r => legal(r) && r.c != null && !store.allRosteredIds.has(r.id) && !store.draftConflict(r, coachId, faDrop, true))
      .sort((a, b) => a.n.localeCompare(b.n))
  );
  const partners = $derived(store.draftState.coaches.filter(c => c.id !== coachId));
  const partnerRoster = $derived(tradeCoach ? store.rosters[tradeCoach] || [] : []);

  $effect(() => { if (faDrop && !roster.includes(faDrop)) faDrop = ''; });
  $effect(() => {
    if (faAdd && !available.some(r => r.id === faAdd)) faAdd = '';
  });
  $effect(() => {
    if (tradeCoach && !partners.some(c => c.id === tradeCoach)) tradeCoach = '';
  });
  $effect(() => {
    if (tradeGive && !roster.includes(tradeGive)) tradeGive = '';
  });
  $effect(() => {
    if (tradeGet && !partnerRoster.includes(tradeGet)) tradeGet = '';
  });

  const graceInlineText = $derived.by(() => {
    const completedAt = store.draftState.completedAt;
    if (!completedAt) return 'Available after the draft.';
    const elapsed = nowMs - Date.parse(completedAt);
    const ms = Math.max(0, 24 * 60 * 60 * 1000 - (Number.isFinite(elapsed) ? elapsed : 0));
    if (!ms) return 'Grace ended. Record only effective moves.';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    return `Grace window: ${h}h ${m}m remaining`;
  });

  const reversedTx = $derived(store.draftState.transactions.filter(isLeagueMove).reverse());

  function formatTxText(tx: (typeof reversedTx)[number]): string {
    if (tx.type === 'free-agent') {
      const dropName = store.dataById.get(tx.drop)?.n || tx.drop;
      const addName = store.dataById.get(tx.add)?.n || tx.add;
      return `${coachName(tx.coachId ?? store.userCoach?.id)} dropped ${dropName}; added ${addName}`;
    }
    const giveName = store.dataById.get(tx.give)?.n || tx.give;
    const getName = store.dataById.get(tx.get)?.n || tx.get;
    const partnerName =
      store.draftState.coaches.find(c => c.id === tx.partnerId)?.name || tx.partnerId;
    return `${coachName(tx.userId)} sent ${giveName} to ${partnerName} for ${getName}`;
  }
</script>

<label class="field">Editing roster for
  <select value={coachId} onchange={selectCoach}>
    {#each store.draftState.coaches as coach, index (coach.id)}
      <option value={coach.id}>{index + 1}. {coach.name}{coach.id === store.userCoach?.id ? ' (you)' : ''}</option>
    {/each}
  </select>
</label>
<div id="graceInline" class="help">{graceInlineText}</div>
{#if phase === 'season'}
  <p class="help">Agreements start next week. Free agents close after Week 6. Recording an effective move changes ownership now.</p>
  <label>Agreement week <input type="number" min="1" step="1" bind:value={agreementWeek} /></label>
  <label><input type="checkbox" bind:checked={effective} /> This move is already effective</label>
{/if}

<details open>
  <summary>Free agent</summary>
  <div class="field">
    <label for="faDrop">Drop</label>
    <select id="faDrop" bind:value={faDrop}>
      <option value="">Choose a roster Pokémon</option>
      {#each roster as id (id)}
        {@const mon = store.dataById.get(id)}
        <option value={id}>{mon?.n || id}</option>
      {/each}
    </select>
  </div>
  <div class="field" style="margin-top:8px">
    <label for="faAdd">Add</label>
    <select id="faAdd" bind:value={faAdd}>
      <option value="">Choose an unclaimed form</option>
      {#each available as r (r.id)}
        <option value={r.id}>{r.n} ({r.c} pts)</option>
      {/each}
    </select>
  </div>
  <p class="help" aria-live="polite">{#if free.ok === true}{coachName(coachId)} drops {store.dataById.get(faDrop)?.n ?? faDrop} for {store.dataById.get(faAdd)?.n ?? faAdd}. Spend: {free.before} → {free.after} / {store.pointCap} points.{:else}{free.reason}{/if}</p>
  <button
    id="faBtn"
    type="button"
    class="btn small"
    style="margin-top:8px"
    disabled={!free.ok}
    onclick={() => { if (store.recordFreeAgent(faDrop, faAdd, week, coachId)) { faDrop = ''; faAdd = ''; effective = false; } }}
  >
    Record free-agent move
  </button>
</details>

<details>
  <summary>Trade</summary>
  <div class="field">
    <label for="tradeCoach">Partner</label>
    <select id="tradeCoach" bind:value={tradeCoach}>
      <option value="">Choose a coach</option>
      {#each partners as c (c.id)}
        <option value={c.id}>{c.name}</option>
      {/each}
    </select>
  </div>
  <div class="field" style="margin-top:8px">
    <label for="tradeGive">{coachName(coachId)} sends</label>
    <select id="tradeGive" bind:value={tradeGive}>
      <option value="">Choose your Pokémon</option>
      {#each roster as id (id)}
        {@const mon = store.dataById.get(id)}
        <option value={id}>{mon?.n || id}</option>
      {/each}
    </select>
  </div>
  <div class="field" style="margin-top:8px">
    <label for="tradeGet">{coachName(tradeCoach)} sends</label>
    <select id="tradeGet" bind:value={tradeGet}>
      <option value="">Choose their Pokémon</option>
      {#each partnerRoster as id (id)}
        {@const mon = store.dataById.get(id)}
        <option value={id}>{mon?.n || id}</option>
      {/each}
    </select>
  </div>
  <p class="help" aria-live="polite">{#if trade.ok === true}{coachName(coachId)} sends {store.dataById.get(tradeGive)?.n ?? tradeGive} for {store.dataById.get(tradeGet)?.n ?? tradeGet}. Spend: {trade.before} → {trade.after} points. Partner: {trade.partnerBefore} → {trade.partnerAfter} points.{:else}{trade.reason}{/if}</p>
  <button
    id="tradeBtn"
    type="button"
    class="btn small"
    style="margin-top:8px"
    disabled={!trade.ok}
    onclick={() => { if (store.recordTrade(tradeCoach, tradeGive, tradeGet, week, coachId)) { tradeGive = ''; tradeGet = ''; effective = false; } }}
  >
    Record trade
  </button>
</details>

<div id="txList" style="margin-top:10px">
  {#if reversedTx.length}
    {#each reversedTx as tx, idx (`${tx.at}-${tx.type}-${idx}`)}
      <div class="tx-row">
        <span>
          <span class="tx-type">{tx.type === 'free-agent' ? 'Free agent' : 'Trade'}</span>
          <br />
          {formatTxText(tx)}
        </span>
        <span class="tx-time">{new SvelteDate(tx.at).toLocaleDateString()}</span>
      </div>
    {/each}
  {:else}
    <div class="empty">No transactions recorded.</div>
  {/if}
</div>
