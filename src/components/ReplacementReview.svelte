<script lang="ts">
  import type { Replacement } from '../lib/draftRecovery.ts';
  let {
    review,
    busy = false,
    onCancel,
    onConfirm,
  }: { review: Replacement; busy?: boolean; onCancel: () => void; onConfirm: () => void } = $props();
</script>
<section class="review" aria-label="Review replacement">
  <h3 class="recovery-title" tabindex="-1">{review.title}</h3>
  <dl><div><dt>Before</dt><dd>{review.before}</dd></div><div><dt>After</dt><dd>{review.after}</dd></div></dl>
  <p>{review.detail}</p>
  <p class="help">A browser recovery copy is required before replacing.</p>
  <div class="actions"><button class="btn small" type="button" onclick={onCancel} disabled={busy}>Cancel</button>
    <button class="btn small danger" type="button" onclick={onConfirm} disabled={busy}>{busy ? 'Checking…' : review.action}</button></div>
</section>
<style>
  .review{grid-column:1/-1;padding:clamp(10px,2vw,18px);border:1px solid var(--warn);background:var(--panel2);margin-bottom:10px}
  h3,p{margin:0 0 .55rem}dl{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));margin:.6rem 0}
  dl div{padding:.5rem;border:1px solid var(--line2)}dt{color:var(--sel);font-weight:bold}dd{margin:.2rem 0;overflow-wrap:anywhere}
  .actions{display:flex;gap:.55rem;flex-wrap:wrap}
</style>
