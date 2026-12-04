<script lang="ts">
  import { store } from '../lib/state.svelte.ts';
</script>

<textarea
  id="planningNotes"
  class="input"
  placeholder="League rules, coach tendencies, targets, contingencies…"
  aria-label="Preparation notes"
  value={store.draftState.notes || ''}
  oninput={(e) => store.setNotes(e.currentTarget.value)}
></textarea>
