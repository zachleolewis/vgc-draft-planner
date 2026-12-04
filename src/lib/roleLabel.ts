/** Format labels without changing the role keys used by saved drafts or scoring. */
export function roleLabel(name: string): string {
  return name.replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{Ll})/gu,
    (_, boundary: string, initial: string) => boundary + initial.toUpperCase());
}
