/** The `?` dialog: every keyboard shortcut and mouse gesture, drawn from the one list in shortcuts.ts. */
import { shortcutRows, type ShortcutGroup, type ShortcutRow } from './shortcuts.ts';

const GROUPS: ReadonlyArray<readonly [ShortcutGroup, string]> = [
  ['Tools', 'Tools'],
  ['Overlays', 'Overlays (map layers)'],
  ['Camera', 'Camera'],
  ['Edit', 'Edit'],
  ['View', 'View'],
  ['Blueprint', 'Blueprint stamps'],
  ['Mouse', 'Mouse'],
];

/** Shown under a group's heading. */
const NOTES: Partial<Record<ShortcutGroup, string>> = {
  Camera:
    'W A S D and Q E work by where they sit on the keyboard. On French AZERTY they are Z Q S D and A E, and House is the key marked W. On other layouts, such as Colemak or Dvorak, a key there that types a tool letter picks that tool instead of turning the view (in the W A S D places it moves the view as well), and the keys that type Q and E turn it too, unless they sit in the W A S D places.',
  Blueprint: 'While a blueprint stamp is on the cursor.',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function renderShortcutsHtml(rows: readonly ShortcutRow[]): string {
  return GROUPS.map(([group, title]) => {
    const own = rows.filter((r) => r.group === group);
    const note = NOTES[group] ? `<p class="shortcut-note">${esc(NOTES[group])}</p>` : '';
    const lines = own
      .map((r) => {
        const keys = r.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ');
        const when = r.when ? ` <span class="shortcut-when">${esc(r.when)}</span>` : '';
        return `<div class="shortcut-row"><dt>${keys}</dt><dd>${esc(r.label)}${when}</dd></div>`;
      })
      .join('');
    return `<section class="shortcut-group" data-group="${group}"><h3>${esc(title)}</h3>${note}<dl>${lines}</dl></section>`;
  }).join('');
}

/** Fill the dialog once and hand back the function that opens it. `?` inside the dialog closes it again. */
export function mountShortcutsSheet(doc: Document): () => void {
  const dialog = doc.getElementById('shortcuts-dialog') as HTMLDialogElement | null;
  const body = doc.getElementById('shortcuts-dialog-body');
  if (body) body.innerHTML = renderShortcutsHtml(shortcutRows());
  dialog?.addEventListener?.('keydown', (e) => {
    if (e.key !== '?' || e.repeat) return;
    e.preventDefault();
    // Or the map's key handler would see `?` with no dialog open and put it straight back up
    e.stopPropagation();
    dialog.close();
  });
  return () => {
    if (dialog && !dialog.open) dialog.showModal?.();
  };
}
