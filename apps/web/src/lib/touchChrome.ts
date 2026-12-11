const TYPING_SURFACE = "input, textarea, select, [contenteditable='true']";

const CONTROL =
  "button, [role='button'], [role='tab'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio'], [role='switch'], [role='checkbox'], [role='radio'], [role='option'], summary, [data-touch='hold']";

function elementFromTarget(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

/** True when a long-press should not open the browser text selection menu. */
export function blocksNativeTouchMenu(target: EventTarget | null): boolean {
  const element = elementFromTarget(target);
  if (!element) return false;
  if (element.closest(TYPING_SURFACE)) return false;
  if (element.closest(CONTROL)) return true;
  return Boolean(element.closest("[data-touch-chrome]"));
}
