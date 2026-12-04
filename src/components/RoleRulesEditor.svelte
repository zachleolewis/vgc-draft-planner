<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { SvelteMap } from 'svelte/reactivity';
  import { legal } from '../../shared/scoring.ts';
  import {
    conditionFields, describeCondition, matchingRoleConditions, normalizeRoleRules,
    operators, rolePresets, type RoleCondition, type RoleField, type RoleOperator, type RoleRule,
  } from '../lib/roleRules.ts';
  import { roleGroup } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';

  const blank = (): RoleCondition => ({ field: 'move', op: '=', value: '' });
  let name = $state('');
  let mode = $state<'all' | 'any'>('all');
  let conditions = $state<RoleCondition[]>([blank()]);
  let editing = $state('');
  let error = $state('');
  let template = $state('');
  let roleSearch = $state('');
  function filteredGroups(rows: readonly RoleRule[], query: string) {
    const groups = new SvelteMap<string, RoleRule[]>();
    const needle = query.trim().toLowerCase();
    for (const role of [...rows].sort((a, b) => a.name.localeCompare(b.name))) {
      const group = roleGroup(role.name);
      if (needle && ![role.name, group].some((text) => text.toLowerCase().includes(needle))) continue;
      groups.set(group, [...(groups.get(group) ?? []), role]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }
  const rules = $derived(store.draftState.roleRules ?? []);
  const savedGroups = $derived(filteredGroups(rules, roleSearch));
  const presetGroups = $derived(filteredGroups(rolePresets, roleSearch));
  const draft = $derived(normalizeRoleRules([{ name: name || 'New role', mode, conditions }])[0]);
  const matches = $derived(draft
    ? store.data.filter((row) => legal(row) && matchingRoleConditions(row, store.wikiDex, draft))
    : []);
  const isNumeric = (field: RoleField) => !['move', 'ability', 'type'].includes(field);

  function open(rule?: RoleRule, copy = false) {
    name = rule ? (copy ? rule.name + ' copy' : rule.name) : '';
    mode = rule?.mode ?? 'all';
    conditions = rule ? rule.conditions.map((item) => ({ ...item })) : [blank()];
    editing = rule && !copy ? rule.name : '';
    error = '';
  }

  function useTemplate() {
    const preset = rolePresets.find((role) => role.name === template);
    if (!preset) return;
    const saved = rules.find((rule) => rule.name === preset.name);
    open(saved ?? preset);
    if (!saved) editing = '';
  }

  function save(e: SubmitEvent) {
    e.preventDefault();
    const raw = name.trim();
    const builtIn = store.defaultRoles.find((role) => role.toLowerCase() === raw.toLowerCase());
    const next = normalizeRoleRules([{ name: builtIn ?? raw, mode, conditions }])[0];
    if (!next) { error = 'Enter a valid name and fill in every condition.'; return; }
    if (rules.some((rule) => rule.name !== editing && rule.name.toLowerCase() === next.name.toLowerCase())) {
      error = 'That role already has a rule. Edit the saved rule instead.';
      return;
    }
    if (!editing && rules.length >= 45) { error = 'This plan already has 45 role rules.'; return; }
    store.setPlanRoleRules([...rules.filter((rule) => rule.name !== editing), next]);
    store.showToast('Saved role: ' + next.name);
    open();
  }

  function setField(index: number, field: RoleField) {
    conditions[index] = { field, op: isNumeric(field) ? '>=' : '=', value: '' };
  }
</script>

<section id="planRoles" aria-label="Roles for this draft plan">
  <h3>Roles for this draft plan</h3>
  <p class="help">Use Champions moves, abilities, typing, and base stats. Pokémon can match multiple roles. Rules show possible roles, not usage. Matching a built-in name replaces its tags in this plan.</p>

  <label class="role-search">Find a saved rule or preset
    <input class="input" type="search" bind:value={roleSearch} placeholder="Search by role or group" />
  </label>
  {#if rules.length}
    <div class="saved-roles">
      {#each savedGroups as [group, roles] (group)}
        <h4>{group}</h4>
        <ul class="saved-rules">
          {#each roles as role (role.name)}
        <li>
          <div><strong>{roleLabel(role.name)}</strong> <span class="muted">· {role.mode.toUpperCase()}</span>
            <div class="help">{role.conditions.map(describeCondition).join(' · ')}</div>
          </div>
          <div class="rule-actions">
            <button type="button" class="btn small" onclick={() => open(role)}>Edit<span class="sr-only"> {roleLabel(role.name)}</span></button>
            <button type="button" class="btn small" onclick={() => open(role, true)}>Duplicate<span class="sr-only"> {roleLabel(role.name)}</span></button>
            <button type="button" class="btn small" onclick={() => {
              store.setPlanRoleRules(rules.filter((item) => item.name !== role.name));
              if (editing === role.name) open();
            }}>Remove<span class="sr-only"> {roleLabel(role.name)}</span></button>
          </div>
        </li>
          {/each}
        </ul>
      {:else}
        <p class="help">No saved rules match.</p>
      {/each}
    </div>
  {/if}

  <div class="rule-actions">
    <label>Example rules
      <select class="input" bind:value={template} onchange={useTemplate}>
        <option value="">Choose a preset…</option>
        {#if template && !presetGroups.some(([, presets]) => presets.some((preset) => preset.name === template))}
          <option value={template}>{template} (selected)</option>
        {/if}
        {#each presetGroups as [group, presets] (group)}
          <optgroup label={group}>
            {#each presets as preset (preset.name)}<option value={preset.name}>{preset.name}</option>{/each}
          </optgroup>
        {:else}
          <option value="" disabled>No presets match.</option>
        {/each}
      </select>
    </label>
    <button type="button" class="btn small" onclick={() => { template = ''; open(); }}>New role</button>
  </div>

  <form class="rule-form" onsubmit={save}>
    <div class="rule-actions">
      <label>Role name <input class="input" id="roleRuleName" bind:value={name} maxlength="60" readonly={Boolean(editing)} required placeholder="e.g. Tailwind setter" /></label>
      <label>Match <select class="input" bind:value={mode}><option value="all">All conditions</option><option value="any">Any condition</option></select></label>
    </div>
    {#each conditions as condition, index (index)}
      <div class="conditions-row">
        <select class="input" aria-label={'Condition ' + (index + 1) + ' field'} value={condition.field}
          onchange={(e) => setField(index, e.currentTarget.value as RoleField)}>
          {#each conditionFields as [key, label] (key)}<option value={key}>{label}</option>{/each}
        </select>
        {#if isNumeric(condition.field)}
          <select class="input" aria-label={'Condition ' + (index + 1) + ' operator'} value={condition.op}
            onchange={(e) => { conditions[index].op = e.currentTarget.value as RoleOperator; }}>
            {#each operators as op (op)}<option value={op}>{op}</option>{/each}
          </select>
        {/if}
        <input class="input" aria-label={'Condition ' + (index + 1) + ' value'}
          inputmode={isNumeric(condition.field) ? 'numeric' : 'text'} maxlength="80" required
          bind:value={conditions[index].value} />
        <button type="button" class="btn small" aria-label={'Remove condition ' + (index + 1)}
          disabled={conditions.length === 1} onclick={() => { conditions = conditions.filter((_, i) => i !== index); }}>×</button>
      </div>
    {/each}
    <p class="help" id="roleRulePreview" aria-live="polite">
      {#if draft}
        {matches.length} draft-legal {matches.length === 1 ? 'match' : 'matches'}{matches.length ? ': ' + matches.slice(0, 6).map((row) => row.n).join(', ') + (matches.length > 6 ? ', …' : '') : ''}
      {:else}Complete a condition to preview matches.{/if}
    </p>
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="rule-actions">
      <button type="button" class="btn small" disabled={conditions.length >= 12} onclick={() => { conditions = [...conditions, blank()]; }}>Add condition</button>
      <button type="submit" class="btn primary">Save role</button>
    </div>
  </form>
</section>

<style>
  .role-search { display: grid; gap: 4px; width: min(100%, 270px); margin: 0 0 8px; }
  .saved-roles { max-height: 15rem; overflow: auto; }
  .saved-roles h4 { margin: 6px 0 1px; }
  .saved-rules { margin: 0 0 10px; padding: 0; list-style: none; }
  .saved-rules li { display: flex; justify-content: space-between; align-items: start; flex-wrap: wrap; gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--line2); }
  .rule-actions, .conditions-row { display: flex; flex-wrap: wrap; align-items: end; gap: 6px; }
  .rule-form { border: 1px solid var(--line2); margin-top: 10px; padding: 8px; }
  .rule-form label, .rule-actions label { display: grid; gap: 4px; }
  .conditions-row { margin-top: 6px; }
  .conditions-row input { flex: 1 1 110px; min-width: 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
