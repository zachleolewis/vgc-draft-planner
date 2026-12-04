<script lang="ts">
  import { TYPE_GLYPHS } from '../../shared/scoring.ts';

  interface Props {
    typeName: string;
  }

  let { typeName }: Props = $props();
</script>

<span class="tag ty-{typeName.toLowerCase()}"><span class="type-glyph" aria-hidden="true">{TYPE_GLYPHS[typeName] || '?'}</span> {typeName}</span>

<style>
  .type-glyph { display: inline-block; min-width: 2ch; text-align: center; }
</style>
