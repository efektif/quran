/** True when a single-key shortcut must yield to typing, a widget or an open dialog. */
export function shouldIgnoreShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return true;
  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return true;
    if (target.closest("input, textarea, select, [role=tablist]")) return true;
  }
  return document.querySelector("[aria-modal=true], dialog[open]") !== null;
}
