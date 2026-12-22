let supportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function restorePopoverTriggerFocus(popover: HTMLElement): void {
  if (!popover.id) return;
  const trigger = document.querySelector<HTMLElement>(
    `button[commandfor="${CSS.escape(popover.id)}"][command="toggle-popover"], button[commandfor="${CSS.escape(popover.id)}"][command="show-popover"]`
  );
  requestAnimationFrame(() => {
    trigger?.focus();
  });
}

export async function closeTopLayer(element: HTMLElement): Promise<void> {
  const isDialog = element instanceof HTMLDialogElement;
  if (isDialog && !element.open) return;
  const isPopover = element.hasAttribute('popover');
  if (isPopover && !element.matches(':popover-open, .\\:popover-open')) return;

  if (!supportsTopLayerExit()) {
    element.setAttribute('data-closing', '');
    const animations = element.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }
    if (!element.hasAttribute('data-closing')) return;
    element.removeAttribute('data-closing');
  }

  if (isDialog) {
    element.close();
  } else if (isPopover) {
    (element as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
  }
}

const wiredDialogs = new WeakSet<HTMLDialogElement>();
const wiredClosedByAny = new WeakSet<HTMLDialogElement>();

/**
 * Installs returnValue cleanup, smooth exit fallback, and `closedby="any"` light-dismiss on dynamically
 * created or static `<dialog>` elements (idempotent per dialog).
 */
export function wireDialogFallback(dialog: HTMLDialogElement): void {
  if (!wiredDialogs.has(dialog)) {
    wiredDialogs.add(dialog);
    dialog.addEventListener('close', () => {
      dialog.removeAttribute('data-closing');
      // Defer reset to a macrotask so later 'close' listeners on the same <dialog>
      // still observe dialog.returnValue before cleanup (microtasks run between listeners).
      setTimeout(() => {
        if (!dialog.open) dialog.returnValue = '';
      }, 0);
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (dialog.getAttribute('closedby') === 'none') return;
      void closeTopLayer(dialog);
    });
    dialog.addEventListener('command', (event) => {
      const cmd = (event as { command?: string }).command;
      if (cmd === 'close' && !supportsTopLayerExit()) {
        event.preventDefault();
        void closeTopLayer(dialog);
      }
    });
  }
  if (!('closedBy' in HTMLDialogElement.prototype) && dialog.getAttribute('closedby') === 'any' && !wiredClosedByAny.has(dialog)) {
    wiredClosedByAny.add(dialog);
    let pressedOutside = false;
    const outside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) {
        void closeTopLayer(dialog);
      }
      pressedOutside = false;
    });
  }
}

export function initModernWebFallbacks(): void {
  // 1. Switch control polyfill (load ONLY when native HTMLInputElement.prototype.switch is absent)
  if (!('switch' in HTMLInputElement.prototype)) {
    void import('input-switch-polyfill/input-switch-polyfill.css');
    void import('input-switch-polyfill');
  }

  // 2. Popover & Invoker Commands polyfills (load ONLY when native APIs are absent)
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    void import('@oddbird/popover-polyfill');
  }
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    void import('invokers-polyfill');
  }

  // 3. Keep aria-expanded synced for toggle-popover invokers (polyfill does not update aria-expanded)
  document.addEventListener(
    'toggle',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.hasAttribute('popover') || !target.id) return;
      const newState = (event as { newState?: string }).newState;
      const isOpen = newState ? newState === 'open' : target.matches(':popover-open, .\\:popover-open');
      const selector = `button[commandfor="${CSS.escape(target.id)}"][command="toggle-popover"]`;
      for (const btn of document.querySelectorAll<HTMLButtonElement>(selector)) {
        btn.setAttribute('aria-expanded', String(isOpen));
      }
    },
    { capture: true }
  );

  // 4. Intercept internal hide-popover command to animate exit & return focus cleanly
  for (const popover of document.querySelectorAll<HTMLElement>('[popover]')) {
    popover.addEventListener('command', (event) => {
      const cmd = (event as { command?: string }).command;
      if (cmd !== 'hide-popover' && cmd !== 'toggle-popover') return;
      const hadFocusInside = popover.contains(document.activeElement);
      const isClosing =
        cmd === 'hide-popover' || popover.matches(':popover-open, .\\:popover-open');
      if (!isClosing) return;

      if (!supportsTopLayerExit()) {
        event.preventDefault();
        void closeTopLayer(popover).then(() => {
          if (hadFocusInside) restorePopoverTriggerFocus(popover);
        });
      } else if (hadFocusInside) {
        restorePopoverTriggerFocus(popover);
      }
    });
  }

  // 5. Dialog returnValue cleanup, smooth exit fallback & closedby="any" light-dismiss
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog')) {
    wireDialogFallback(dialog);
  }

  // 6. Toolbar focusgroup roving-tabindex fallback (install ONLY when native focusGroup is absent)
  if (!('focusGroup' in HTMLElement.prototype)) {
    const toolbars = document.querySelectorAll<HTMLElement>('[role="toolbar"][focusgroup]');
    for (const bar of toolbars) {
      const getItems = (): HTMLButtonElement[] =>
        Array.from(bar.querySelectorAll<HTMLButtonElement>('button')).filter((b) => !b.disabled);

      const initialItems = getItems();
      initialItems.forEach((b, i) => {
        b.tabIndex = i === 0 ? 0 : -1;
      });

      bar.addEventListener('focusin', (e) => {
        const target = e.target as HTMLElement | null;
        const items = getItems();
        if (target instanceof HTMLButtonElement && items.includes(target)) {
          items.forEach((b) => {
            b.tabIndex = b === target ? 0 : -1;
          });
        }
      });

      bar.addEventListener('keydown', (e) => {
        const target = e.target as HTMLElement | null;
        if (!(target instanceof HTMLButtonElement)) return;
        const visibleItems = getItems().filter((b) => b.offsetParent !== null);
        const idx = visibleItems.indexOf(target);
        if (idx === -1) return;

        const vertical = bar.getAttribute('aria-orientation') === 'vertical';
        const rtl = getComputedStyle(bar).direction === 'rtl';
        const steps: Record<string, number> = vertical
          ? { ArrowDown: 1, ArrowUp: -1 }
          : { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };

        let nextIdx = -1;
        if (e.key in steps) {
          nextIdx = (idx + steps[e.key] + visibleItems.length) % visibleItems.length;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = visibleItems.length - 1;
        } else {
          return;
        }

        e.preventDefault();
        visibleItems.forEach((b, i) => {
          b.tabIndex = i === nextIdx ? 0 : -1;
        });
        visibleItems[nextIdx].focus();
      });
    }
  }
}
