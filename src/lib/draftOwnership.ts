import type { FormOwnership, MegaOwnership } from '../../shared/types.ts';

export const ownershipFields = ['megaOwnership', 'genderOwnership', 'regionalOwnership', 'otherFormOwnership'] as const;

export function isMegaOwnership(value: unknown): value is MegaOwnership {
  return value === 'split' || value === 'species';
}

const megaPattern = /(?:^Mega[ -]|[ -]Mega(?:[ -]|$))/i;
const regionalPattern = /[- ](?:alola(?:n)?|galar(?:ian)?|hisui(?:an)?|paldea(?:n)?)(?:[- ]|$)/i;
const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
const genderForms = new Set(['indeedee', 'meowstic', 'basculegion', 'oinkologne', 'pyroar', 'unfezant', 'jellicent', 'frillish']);
type Rule = FormOwnership | MegaOwnership;

function formKey(id: string, species: string, policy: FormOwnership): string {
  const family = norm(species);
  const exact = norm(id);
  if (genderForms.has(family)) {
    const gender = /[- ](?:f|female)$/i.test(id) ? 'f' : /[- ](?:m|male)$/i.test(id) || exact === family ? 'm' : null;
    if (gender) return policy.genderOwnership === 'split' ? 'gender:' + family + ':' + gender : species;
  }
  if (regionalPattern.test(id)) return policy.regionalOwnership === 'split' ? 'regional:' + exact : species;
  return policy.otherFormOwnership === 'split' && exact !== family ? 'form:' + exact : species;
}

function parentForm(id: string) {
  return id.replace(/^Mega[ -]+(.+?)(?:[ -]+[XYZ])?$/i, '$1').replace(/[- ]Mega(?:[- ][XYZ])?$/i, '');
}

/** Global draft rights; split Megas claim their independently priced form. */
export function draftClaim(id: string, species: string, rule: Rule = 'split'): string {
  const policy = typeof rule === 'string' ? { megaOwnership: rule } : rule;
  const form = id.trim();
  if (megaPattern.test(form) && policy.megaOwnership === 'split') {
    const canonical = form.replace(/^Mega[ -]+(.+?)(?:[ -]+([XYZ]))?$/i, (_, base: string, variant?: string) =>
      base + '-Mega' + (variant ?? ''));
    return 'mega:' + norm(canonical);
  }
  return rosterClaim(form, species, policy);
}

/** A coach still cannot roster both a Mega and its own underlying form. */
export function rosterClaim(id: string, species: string, policy: FormOwnership = {}): string {
  const form = id.trim();
  const underlying = megaPattern.test(form) ? parentForm(form) : form;
  return formKey(norm(form) === 'floettemega' ? 'Floette-Eternal' : underlying, species, policy);
}
