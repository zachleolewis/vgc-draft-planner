/** Ignore embedded actions (e.g. Watch); the row's own name button is a valid target. */
export function isBoardRowTarget(event: MouseEvent): boolean {
  const action = event.target instanceof Element
    ? event.target.closest('button, a, input, select, textarea, [role="button"], [contenteditable="true"]') : null;
  return !action || action === event.currentTarget || action.hasAttribute('data-row-name');
}
