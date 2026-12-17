<script lang="ts">
  import { tick, type Snippet } from 'svelte';

  let { label, value = '', choices, placeholder = 'Choose…', large = false, icon, onChoose }: {
    label: string;
    value?: string;
    choices: readonly { value: string; label: string }[];
    placeholder?: string;
    large?: boolean;
    icon?: Snippet<[string]>;
    onChoose: (value: string) => void;
  } = $props();

  const id = $props.id();
  let open = $state(false);
  let root = $state<HTMLElement>();
  let trigger = $state<HTMLButtonElement>();

  function focusOption(index: number) {
    const options = root?.querySelectorAll<HTMLButtonElement>('[role=option]');
    options?.[Math.max(0, Math.min(index, options.length - 1))]?.focus();
  }

  async function show(last = false) {
    open = true;
    await tick();
    const selected = choices.findIndex(option => option.value === value);
    focusOption(selected >= 0 ? selected : last ? choices.length - 1 : 0);
  }

  function keydown(event: KeyboardEvent) {
    const options = [...root?.querySelectorAll<HTMLButtonElement>('[role=option]') ?? []];
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      open = false;
      trigger?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) void show(event.key === 'ArrowUp');
      else focusOption(index + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (open && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      focusOption(event.key === 'Home' ? 0 : options.length - 1);
    }
  }
</script>

<svelte:window onclick={event => { if (open && event.target instanceof Node && !root?.contains(event.target)) open = false; }} />

<div class="choice" class:large bind:this={root} onfocusout={event => {
  if (event.relatedTarget instanceof Node && !root?.contains(event.relatedTarget)) open = false;
}}>
  <span id={id + '-label'}>{label}</span>
  <button class="btn trigger" type="button" bind:this={trigger} aria-haspopup="listbox" aria-expanded={open}
    aria-labelledby={id + '-label ' + id + '-value'} aria-controls={open ? id + '-options' : undefined}
    disabled={!choices.length} onkeydown={keydown} onclick={() => { if (open) open = false; else void show(); }}>
    <span class="choice-label">{#if icon && value}{@render icon(value)}{/if}<span id={id + '-value'}>{choices.find(option => option.value === value)?.label ?? (value || placeholder)}</span></span>
    <span aria-hidden="true">▾</span>
  </button>
  {#if open}
    <div class="choices" id={id + '-options'} role="listbox" aria-labelledby={id + '-label'}>
      {#each choices as option (option.value)}
        <button type="button" role="option" tabindex="-1" aria-selected={value === option.value} onkeydown={keydown}
          onclick={() => { onChoose(option.value); open = false; trigger?.focus(); }}>
          <span class="choice-label">{#if icon && option.value}{@render icon(option.value)}{/if}<span>{option.label}</span></span>
          {#if value === option.value}<span aria-hidden="true">✓</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .choice { display: grid; position: relative; gap: .25rem; min-width: 0; text-align: start; }
  .trigger, .choices button { display: flex; justify-content: space-between; gap: .5rem; align-items: center; width: 100%; text-align: start; overflow-wrap: anywhere; }
  .trigger { min-height: 2.5rem; }
  .large .trigger { min-height: 48px; }
  .large .choices button { min-height: 44px; }
  .choice-label { display: flex; align-items: center; gap: .45rem; min-width: 0; }
  .choices { position: absolute; z-index: 8; top: calc(100% + .2rem); inset-inline: 0; display: grid; max-height: 15rem;
    overflow-y: auto; padding: .25rem; border: 1px solid var(--line2); border-radius: var(--radius-sm, .35rem);
    background: var(--surface-highlight); box-shadow: 0 .5rem 1rem #0004; }
  .choices button { appearance: none; padding: .5rem; border: 0; border-radius: var(--radius-sm, .35rem); background: transparent; color: inherit; cursor: pointer; }
  .choices button:is(:hover, :focus-visible, [aria-selected="true"]) { background: var(--surface-inset); color: var(--accent); }
  .choices button:focus-visible { outline-offset: -2px; }
  @media (max-width: 420px) {
    .large .trigger { min-height: 66px; padding: .35rem .45rem; gap: .25rem; text-transform: none; }
    .large .trigger .choice-label { display: grid; gap: .15rem; }
    .large .trigger > span:last-child { align-self: start; }
  }
</style>
