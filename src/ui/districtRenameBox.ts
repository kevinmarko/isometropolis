/**
 * A small floating text box for renaming a district where its name floats on the map (click the label).
 * It only collects the text: the caller commits through `WorldState.renameDistrict`, the same path the District
 * panel and City Hall use, so the name is cleaned, remembered as custom and saved the same way.
 */
import { DISTRICT_NAME_MAX } from '../sim/districtIdentity.ts';

export interface DistrictRenameOptions {
  /** Centre of the box in page (client) px. */
  x: number;
  y: number;
  /** Width in px. */
  width: number;
  initial: string;
  /** Commit the typed name. Return false when it is not acceptable (the box stays open and says so). */
  onCommit: (name: string) => boolean;
  onClose?: () => void;
}

let openBox: HTMLInputElement | null = null;
// [review-fix] L1: inline message under the box, shown when Enter is pressed on a name that is empty or not accepted.
// Style it with `.district-rename-msg` (and `.district-rename-msg.is-visible`) in style.css; the inline fallback below
// keeps it readable until then.
let openMsg: HTMLDivElement | null = null;
export const DISTRICT_RENAME_EMPTY_TEXT = 'Give the district a name';

export function isDistrictRenameOpen(): boolean {
  return openBox !== null;
}

export function closeDistrictRename(): void {
  const box = openBox;
  if (!box) return;
  openBox = null;
  box.remove();
  openMsg?.remove(); // [review-fix] L1
  openMsg = null;
}

export function openDistrictRename(opts: DistrictRenameOptions): HTMLInputElement {
  closeDistrictRename();
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'district-rename-input';
  input.maxLength = DISTRICT_NAME_MAX;
  input.value = opts.initial;
  input.setAttribute('aria-label', 'District name');
  input.title = `Type a name (1 to ${DISTRICT_NAME_MAX} characters), then press Enter. Esc cancels.`;
  input.style.left = `${Math.round(opts.x - opts.width / 2)}px`;
  input.style.top = `${Math.round(opts.y - 14)}px`;
  input.style.width = `${Math.round(opts.width)}px`;
  document.body.appendChild(input);
  openBox = input;

  // [review-fix] L1: visible feedback for an empty or rejected name (was only a thin red border)
  const msg = document.createElement('div');
  msg.className = 'district-rename-msg';
  msg.id = 'district-rename-msg';
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  msg.style.cssText = [
    'position:fixed',
    'z-index:60',
    'box-sizing:border-box',
    'pointer-events:none',
    'text-align:center',
    'padding:4px 10px',
    'border-radius:10px',
    'font:600 12px Inter,system-ui,sans-serif',
    'color:#fee2e2',
    'background:rgba(127,29,29,0.94)',
    'box-shadow:0 6px 18px rgba(0,0,0,0.45)',
    `left:${input.style.left}`,
    `top:${Math.round(opts.y - 14) + 32}px`,
    `width:${input.style.width}`,
  ].join(';');
  document.body.appendChild(msg);
  openMsg = msg;
  input.setAttribute('aria-describedby', msg.id);
  const hideMsg = (): void => {
    msg.hidden = true;
    msg.classList.remove('is-visible');
    input.removeAttribute('aria-invalid');
  };
  const showMsg = (text: string): void => {
    msg.textContent = text;
    msg.hidden = false;
    msg.classList.add('is-visible');
    input.setAttribute('aria-invalid', 'true');
  };

  let finished = false;
  const finish = (commit: boolean): void => {
    if (finished) return;
    if (commit) {
      if (!opts.onCommit(input.value)) {
        input.classList.add('is-invalid');
        input.title = `A district name needs 1 to ${DISTRICT_NAME_MAX} characters.`;
        showMsg(input.value.trim().length === 0 ? DISTRICT_RENAME_EMPTY_TEXT : `Names run 1 to ${DISTRICT_NAME_MAX} characters`); // [review-fix] L1
        return;
      }
    }
    finished = true;
    if (openBox === input) openBox = null;
    input.remove();
    msg.remove(); // [review-fix] L1
    if (openMsg === msg) openMsg = null;
    opts.onClose?.();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // single letters are tool hotkeys
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('input', () => {
    input.classList.remove('is-invalid');
    hideMsg(); // [review-fix] L1
  });
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  // Clicking away keeps a good name and drops a bad one.
  input.addEventListener('blur', () => {
    if (finished) return;
    const typed = input.value.trim();
    if (typed.length > 0 && typed !== opts.initial) opts.onCommit(input.value);
    finished = true;
    if (openBox === input) openBox = null;
    input.remove();
    msg.remove(); // [review-fix] L1
    if (openMsg === msg) openMsg = null;
    opts.onClose?.();
  });
  input.focus();
  input.select();
  return input;
}
