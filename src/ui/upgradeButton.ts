/**
 * The Inspect tab's Upgrade button re-uses the inspector's own upgrade button, so the cost check and the build stay in
 * one place. These helpers find that button in the inspector HTML and forward a click to it.
 */

export interface UpgradeButton {
  /** The `data-inspector-action` value, such as `upgrade-service`. */
  action: string;
  /** The button's text with tags removed and entities decoded (emoji kept; the strip strips them). */
  label: string;
}

/** Shown when the strip's Upgrade no longer matches a working inspector button (it was used, or the tile changed). */
export const UPGRADE_GONE_MESSAGE = 'That upgrade is not available right now. Select the building again to see what it can do.';

const UPGRADE_BUTTON = /<button\b[^>]*\bdata-inspector-action="(upgrade-[a-z0-9-]+)"[^>]*>([\s\S]*?)<\/button>/;
const SAFE_ACTION = /^[a-z0-9-]+$/;

/** The first upgrade button in the inspector HTML, or undefined when it has none. */
export function findUpgradeButton(inspectorHtml: string): UpgradeButton | undefined {
  const m = UPGRADE_BUTTON.exec(inspectorHtml);
  if (!m) return undefined;
  const label = m[2]
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&'); // last, so "&amp;lt;" becomes the text "&lt;"
  return { action: m[1], label };
}

interface ClickableButton {
  disabled?: boolean;
  click(): void;
}

/**
 * Click the inspector button for `action`. Returns true when it was clicked. When the button has gone or is disabled,
 * tells the player through `announce` instead of doing nothing. Unknown or unsafe action names are ignored.
 */
export function forwardInspectorAction(
  action: string | undefined,
  root: { querySelector(selector: string): unknown } | null | undefined,
  announce: (message: string) => void
): boolean {
  if (!action || !SAFE_ACTION.test(action) || !root) return false;
  const btn = root.querySelector(`#tile-inspector [data-inspector-action="${action}"]`) as ClickableButton | null;
  if (!btn || btn.disabled) {
    announce(UPGRADE_GONE_MESSAGE);
    return false;
  }
  btn.click();
  return true;
}
