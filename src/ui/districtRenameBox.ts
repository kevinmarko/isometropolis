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

export function isDistrictRenameOpen(): boolean {
  return openBox !== null;
}

export function closeDistrictRename(): void {
  const box = openBox;
  if (!box) return;
  openBox = null;
  box.remove();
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

  let finished = false;
  const finish = (commit: boolean): void => {
    if (finished) return;
    if (commit) {
      if (!opts.onCommit(input.value)) {
        input.classList.add('is-invalid');
        input.title = `A district name needs 1 to ${DISTRICT_NAME_MAX} characters.`;
        return;
      }
    }
    finished = true;
    if (openBox === input) openBox = null;
    input.remove();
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
  input.addEventListener('input', () => input.classList.remove('is-invalid'));
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  // Clicking away keeps a good name and drops a bad one.
  input.addEventListener('blur', () => {
    if (finished) return;
    const typed = input.value.trim();
    if (typed.length > 0 && typed !== opts.initial) opts.onCommit(input.value);
    finished = true;
    if (openBox === input) openBox = null;
    input.remove();
    opts.onClose?.();
  });
  input.focus();
  input.select();
  return input;
}
