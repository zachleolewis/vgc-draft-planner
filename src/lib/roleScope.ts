import { roleGroup } from './rolePreview.ts';

export function collectRoleGroups(roles: readonly string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const role of new Set(roles)) {
    const label = roleGroup(role);
    const existing = groups.get(label);
    if (existing) existing.push(role);
    else groups.set(label, [role]);
  }
  return groups;
}

export function scopedRoles(groups: Map<string, string[]>, group: string, query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (needle) return [...groups].flatMap(([label, roles]) => roles.filter(role =>
    role.toLowerCase().includes(needle) || label.toLowerCase().includes(needle)
  ));
  return groups.get(group) ?? groups.values().next().value ?? [];
}
