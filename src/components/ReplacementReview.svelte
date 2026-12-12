<script lang="ts">
  import type { Replacement } from '../lib/draftRecovery.ts';
  let {
    review,
    busy = false,
    restoreBoard = $bindable(false),
    onCancel,
    onConfirm,
  }: { review: Replacement; busy?: boolean; restoreBoard?: boolean; onCancel: () => void; onConfirm: () => void } = $props();
</script>
<section class="review" aria-label="Review replacement">
  <h3 class="recovery-title" tabindex="-1">{review.title}</h3>
  <dl><div><dt>Before</dt><dd>{review.before}</dd></div><div><dt>After</dt><dd>{review.after}</dd></div></dl>
  <p>{review.detail}</p>
  {#if review.additive}
    <label><input type="checkbox" bind:checked={restoreBoard} disabled={busy} /> Replace this browser's shared Board views, shortcuts and layout with the backup settings</label>
  {:else}
    <p class="help">Replacement requires a recovery copy.</p>
  {/if}
  <div class="actions"><button class="btn small" type="button" onclick={onCancel} disabled={busy}>Cancel</button>
    <button class="btn small" class:danger={!review.additive} type="button" onclick={onConfirm} disabled={busy}>{busy ? 'Checking…' : review.action}</button></div>
</section>
<style>
  .review{grid-column:1/-1;padding:clamp(10px,2vw,18px);border:1px solid var(--warn);background:var(--panel2);margin-bottom:10px}
  h3,p{margin:0 0 .55rem}dl{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));margin:.6rem 0}
  dl div{padding:.5rem;border:1px solid var(--line2)}dt{color:var(--sel);font-weight:bold}dd{margin:.2rem 0;overflow-wrap:anywhere}
  .actions{display:flex;gap:.55rem;flex-wrap:wrap}
</style>
