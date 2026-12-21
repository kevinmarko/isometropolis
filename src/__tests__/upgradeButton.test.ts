import { describe, expect, it, vi } from 'vitest';
import { findUpgradeButton, forwardInspectorAction, UPGRADE_GONE_MESSAGE } from '../ui/upgradeButton.ts';

describe('findUpgradeButton', () => {
  it('finds the first upgrade button and its text without tags or entities', () => {
    const html =
      '<button data-inspector-action="reverse-lanes">Reverse</button>' +
      '<button type="button" class="mini-btn" data-inspector-action="upgrade-service" title="x">⬆ Upgrade to Lv 2 · <b>120</b>🪙 &amp; more</button>' +
      '<button data-inspector-action="upgrade-corridor">Second</button>';
    expect(findUpgradeButton(html)).toEqual({ action: 'upgrade-service', label: '⬆ Upgrade to Lv 2 · 120🪙 & more' });
  });

  it('finds corridor and transit upgrades too', () => {
    expect(findUpgradeButton('<button data-corridor-kind="rail" data-inspector-action="upgrade-corridor">Rail</button>')?.action).toBe(
      'upgrade-corridor'
    );
    expect(findUpgradeButton('<button data-inspector-action="upgrade-transit-station">Hub</button>')?.action).toBe(
      'upgrade-transit-station'
    );
  });

  it('returns undefined when there is no upgrade button', () => {
    expect(findUpgradeButton('')).toBeUndefined();
    expect(findUpgradeButton('<button data-inspector-action="reroll">Reroll</button>')).toBeUndefined();
    expect(findUpgradeButton('<div data-inspector-action="upgrade-service">not a button</div>')).toBeUndefined();
  });

  it('decodes &amp;lt; as the text &lt;, not a tag', () => {
    expect(findUpgradeButton('<button data-inspector-action="upgrade-service">a &amp;lt;b&amp;gt;</button>')?.label).toBe('a &lt;b&gt;');
  });
});

describe('forwardInspectorAction', () => {
  function rootWith(button: { disabled: boolean } | null) {
    const click = vi.fn();
    const el = button ? { disabled: button.disabled, click } : null;
    const querySelector = vi.fn(() => el);
    return { root: { querySelector }, click, querySelector };
  }

  it('clicks the inspector button for the action', () => {
    const { root, click, querySelector } = rootWith({ disabled: false });
    const announce = vi.fn();
    expect(forwardInspectorAction('upgrade-service', root, announce)).toBe(true);
    expect(querySelector).toHaveBeenCalledWith('#tile-inspector [data-inspector-action="upgrade-service"]');
    expect(click).toHaveBeenCalledOnce();
    expect(announce).not.toHaveBeenCalled();
  });

  it('says so when the button has gone', () => {
    const { root } = rootWith(null);
    const announce = vi.fn();
    expect(forwardInspectorAction('upgrade-service', root, announce)).toBe(false);
    expect(announce).toHaveBeenCalledWith(UPGRADE_GONE_MESSAGE);
  });

  it('says so when the button is disabled, and does not click it', () => {
    const { root, click } = rootWith({ disabled: true });
    const announce = vi.fn();
    expect(forwardInspectorAction('upgrade-service', root, announce)).toBe(false);
    expect(click).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(UPGRADE_GONE_MESSAGE);
  });

  it('ignores missing or unsafe action names without a message', () => {
    const { root, querySelector } = rootWith({ disabled: false });
    const announce = vi.fn();
    expect(forwardInspectorAction(undefined, root, announce)).toBe(false);
    expect(forwardInspectorAction('x"],body[a="', root, announce)).toBe(false);
    expect(querySelector).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('the message says what to do in plain words', () => {
    expect(UPGRADE_GONE_MESSAGE).toMatch(/select the building again/i);
    expect(UPGRADE_GONE_MESSAGE).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });
});
