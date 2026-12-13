import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import ItemRow from './ItemRow.svelte';
import type { Item } from '../lib/types';
import { DUR } from '../lib/motion';
import { AXIS_LOCK_PX, HOLD_TO_EDIT_MS } from '../lib/swipe';
import { pointerEvent } from '../lib/testing/pointer';
import {
  contrast,
  declaration,
  FLAVOURS,
  OFFERED_ACCENTS,
  resolveColour,
  themeVars,
} from '../lib/testing/contrast';

function item(partial: Partial<Item> & { id: string; name: string }): Item {
  return {
    note: null,
    icon: null,
    category: 'Other',
    status: 'active',
    source: null,
    added_by: null,
    created_at: new Date().toISOString(),
    checked_at: null,
    sort_key: 0,
    shop_id: null,
    ...partial,
  };
}

describe('ItemRow', () => {
  it('renders a monogram (first letter) when icon is null and the name has no slug', () => {
    // 'Kryptonite' has no matching icon slug, so the chip falls back to a monogram.
    render(ItemRow, { item: item({ id: '1', name: 'Kryptonite', icon: null }), onToggle: vi.fn() });
    expect(screen.getByText('K')).toBeTruthy();
  });

  it('resolves a line icon from the name when icon is null but the name maps to a slug', () => {
    // Catalogue/legacy rows can store icon:null; the name-derived slug ('milk')
    // is in the icon map, so a real line icon renders instead of a bare letter.
    const { container } = render(ItemRow, {
      item: item({ id: '2', name: 'Milk', icon: null }),
      onToggle: vi.fn(),
    });
    expect(screen.queryByText('M')).toBeNull();
    expect(container.querySelector('svg')).toBeTruthy();
  });

  // The monogram letter's contrast — it is text, so 4.5:1, on the bare shelf now
  // that the square behind it has gone — is measured with the item icons for
  // every flavour and accent in lib/accentInk.test.ts.

  // An item's note is the smallest text on the row, and it sat just under the
  // floor in Latte: subtext0 on stock Latte base measured 4.37:1. Lifting
  // Latte's base toward white (scripts/gen-theme.mjs) is what clears it, so this
  // pins the two together — a later retune of either one is re-measured here.
  describe('note contrast', () => {
    const file = new URL('./ItemRow.svelte', '' + import.meta.url);
    const fg = declaration(file, '.note', 'color')!;
    for (const flavour of FLAVOURS)
      it(`reads a note at 4.5:1 on the shelf in ${flavour}`, () => {
        const vars = themeVars(flavour, 'peach');
        expect(contrast(resolveColour(fg, vars), resolveColour('var(--ctp-base)', vars))).toBeGreaterThanOrEqual(4.5);
      });
  });

  // The pencil is the one visible way to edit or delete a row, so it clears the
  // 3:1 a graphic needs in every flavour (Latte's overlay0 measured 2.56:1).
  describe('pencil contrast', () => {
    const file = new URL('./ItemRow.svelte', '' + import.meta.url);
    const fg = declaration(file, '.icon-btn', 'color')!;
    for (const flavour of FLAVOURS)
      it(`shows the pencil at 3:1 on the shelf in ${flavour}`, () => {
        const vars = themeVars(flavour, 'peach');
        expect(contrast(resolveColour(fg, vars), resolveColour('var(--ctp-base)', vars))).toBeGreaterThanOrEqual(3);
      });
  });

  it('calls onToggle with the item id when the row is clicked', async () => {
    const onToggle = vi.fn();
    render(ItemRow, { item: item({ id: 'abc', name: 'Milk' }), onToggle });
    await fireEvent.click(screen.getByRole('button', { name: /^Milk$/ }));
    expect(onToggle).toHaveBeenCalledWith('abc');
  });
});

/** Drag the row to `toX` and let go — far enough to commit by distance. */
function swipeTo(container: HTMLElement, toX: number) {
  const row = container.querySelector('.row') as HTMLElement;
  const content = container.querySelector('.swipe-content') as HTMLElement;
  // Distance commit is a fraction of the row's width, and jsdom lays nothing out.
  Object.defineProperty(row, 'offsetWidth', { value: 300, configurable: true });
  const lead = toX > 0 ? AXIS_LOCK_PX + 5 : -(AXIS_LOCK_PX + 5);
  row.dispatchEvent(pointerEvent('pointerdown', { x: 0 }));
  window.dispatchEvent(pointerEvent('pointermove', { x: lead }));
  window.dispatchEvent(pointerEvent('pointermove', { x: toX }));
  window.dispatchEvent(pointerEvent('pointerup', { x: toX }));
  return { row, content };
}

// A committed swipe must finish the journey the thumb started, in the direction
// it was thrown. Left already did; right snapped the row home in a single frame
// from up to ~190px out and then played the tap check-off instead. That is not a
// slower or plainer animation, it is a discontinuity — and the grammar was
// inverted with it: a REJECTED swipe rubber-bands home over 200ms, so failure
// had smoother feedback than success and the two were indistinguishable for the
// first frame. Direction, colour and glyph carry what the gesture MEANS; the
// kinematics are the same on both sides.
describe('ItemRow swipe commit', () => {
  it('carries a committed right-swipe off to the right, like a delete leaves left', () => {
    const { container } = render(ItemRow, {
      item: item({ id: 'pk', name: 'Pine Kernels' }),
      onToggle: vi.fn(),
      onSwipeRight: vi.fn(),
      onSwipeLeft: vi.fn(),
    });

    const { content } = swipeTo(container as HTMLElement, 150);

    expect(content.style.transform).toBe('translateX(100%)');
    expect(content.style.transition).toContain(`${DUR.swipeCommit}ms`);
  });

  it('leaves the basket field showing under the departing row', () => {
    // The delete path does not clear its trash field either: the field belongs
    // to the row that is leaving and should go when its box does, not a frame
    // before it starts moving.
    const { container } = render(ItemRow, {
      item: item({ id: 'pk', name: 'Pine Kernels' }),
      onToggle: vi.fn(),
      onSwipeRight: vi.fn(),
      onSwipeLeft: vi.fn(),
    });

    swipeTo(container as HTMLElement, 150);

    const field = container.querySelector('.swipe-field.basket') as HTMLElement;
    expect(field.style.opacity).not.toBe('0');
  });

  it('still carries a committed left-swipe off to the left', () => {
    // The path this change is matching — guards against fixing one by breaking
    // the other.
    const { container } = render(ItemRow, {
      item: item({ id: 'pk', name: 'Pine Kernels' }),
      onToggle: vi.fn(),
      onSwipeRight: vi.fn(),
      onSwipeLeft: vi.fn(),
    });

    const { content } = swipeTo(container as HTMLElement, -150);

    expect(content.style.transform).toBe('translateX(-100%)');
    expect(content.style.transition).toContain(`${DUR.swipeCommit}ms`);
  });

  it('commits the check-off on the spot, without waiting for the slide', () => {
    // The hold system's proudest property (lib/hold.svelte.ts): presentation
    // never delays a mutation, so a hold that is dropped costs an animation and
    // never a check-off. The left path can afford its 60% handoff because a
    // delete has an undo behind it; this one must not start queueing.
    const onSwipeRight = vi.fn();
    const { container } = render(ItemRow, {
      item: item({ id: 'pk', name: 'Pine Kernels' }),
      onToggle: vi.fn(),
      onSwipeRight,
      onSwipeLeft: vi.fn(),
    });

    swipeTo(container as HTMLElement, 150);

    expect(onSwipeRight).toHaveBeenCalledTimes(1);
  });
});

describe('ItemRow shop name', () => {
  it('shows the shop when given one, alongside any note', () => {
    const { getByText } = render(ItemRow, {
      props: { item: item({ id: 'h', name: 'Honey', note: 'runny' }), onToggle: vi.fn(), shopName: 'Market' },
    });
    expect(getByText('Market')).toBeTruthy();
    expect(getByText(/runny/)).toBeTruthy();
  });

  it('sets the shop apart as a pill at the end of the row, not on the note line', () => {
    const { container } = render(ItemRow, {
      props: { item: item({ id: 'h', name: 'Honey', note: 'runny' }), onToggle: vi.fn(), shopName: 'Market' },
    });
    const shop = container.querySelector('.toggle > .shop-pill') as HTMLElement;
    expect(shop.textContent?.trim()).toBe('Market');
    expect(container.querySelector('.note')?.textContent?.trim()).toBe('runny');
  });

  it('adds no note line for a shop alone', () => {
    const { container } = render(ItemRow, {
      props: { item: item({ id: 'h', name: 'Honey' }), onToggle: vi.fn(), shopName: 'Market' },
    });
    expect(container.querySelector('.note')).toBeNull();
    expect(container.querySelector('.shop-pill')?.textContent?.trim()).toBe('Market');
  });

  it('shows nothing extra without one', () => {
    const { container } = render(ItemRow, {
      props: { item: item({ id: 'h', name: 'Honey' }), onToggle: vi.fn() },
    });
    expect(container.querySelector('.shop-pill')).toBeNull();
    expect(container.querySelector('.note')).toBeNull();
  });
});

// With shops, a left swipe stops deleting and asks where to buy the item. It is
// a question, not an outcome, so the row comes home and the picker opens at once.
describe('ItemRow left swipe to pick a shop', () => {
  it('springs the row back and asks straight away, instead of sliding it off', () => {
    const onSwipeLeft = vi.fn();
    const { container } = render(ItemRow, {
      item: item({ id: 'h', name: 'Honey' }),
      onToggle: vi.fn(),
      onSwipeLeft,
      leftAction: 'shop',
    });

    const { content } = swipeTo(container as HTMLElement, -150);

    expect(onSwipeLeft).toHaveBeenCalledTimes(1);
    expect(content.style.transform).not.toBe('translateX(-100%)');
  });

  it('leaves the row ready for the next gesture', () => {
    const onSwipeLeft = vi.fn();
    const { container } = render(ItemRow, {
      item: item({ id: 'h', name: 'Honey' }),
      onToggle: vi.fn(),
      onSwipeLeft,
      leftAction: 'shop',
    });
    swipeTo(container as HTMLElement, -150);
    swipeTo(container as HTMLElement, -150);
    expect(onSwipeLeft).toHaveBeenCalledTimes(2);
  });

  it('shows a shop behind the row, not a bin', () => {
    const { container } = render(ItemRow, {
      item: item({ id: 'h', name: 'Honey' }),
      onToggle: vi.fn(),
      onSwipeLeft: vi.fn(),
      leftAction: 'shop',
    });
    const field = container.querySelector('.swipe-field.shop') as HTMLElement;
    expect(field).toBeTruthy();
    // The field is the whole row's ground, never the little pill (a shared
    // class once gave it the pill's half-width capsule).
    expect(field.classList.contains('shop-pill')).toBe(false);
    expect(container.querySelector('.swipe-field.trash')).toBeNull();
  });
});

// Holding a row opens its edit sheet (where Remove lives). Holding the icon is
// still the reorder lift, and a hold that wanders is a scroll or a swipe.
describe('ItemRow hold to edit', () => {
  function setup() {
    vi.useFakeTimers();
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const { container } = render(ItemRow, {
      item: item({ id: 'h', name: 'Honey' }),
      onToggle,
      onOpen,
      onSwipeLeft: vi.fn(),
    });
    const row = container.querySelector('.row') as HTMLElement;
    const name = container.querySelector('.name') as HTMLElement;
    return { onOpen, onToggle, row, name, container };
  }

  it('opens the item after a still hold, and the release does not tick it off', () => {
    const { onOpen, onToggle, name } = setup();
    name.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
    vi.advanceTimersByTime(HOLD_TO_EDIT_MS);
    window.dispatchEvent(pointerEvent('pointerup', { x: 10, y: 10 }));
    (name.closest('button') as HTMLElement).click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('a quick tap still ticks off, and opens nothing', () => {
    const { onOpen, name } = setup();
    name.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
    vi.advanceTimersByTime(HOLD_TO_EDIT_MS / 3);
    window.dispatchEvent(pointerEvent('pointerup', { x: 10, y: 10 }));
    vi.advanceTimersByTime(HOLD_TO_EDIT_MS);
    expect(onOpen).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('a finger that moves (a scroll or a swipe) never becomes a hold', () => {
    const { onOpen, name } = setup();
    name.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
    window.dispatchEvent(pointerEvent('pointermove', { x: 10, y: 10 + AXIS_LOCK_PX + 4 }));
    vi.advanceTimersByTime(HOLD_TO_EDIT_MS);
    expect(onOpen).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('holding the icon is left to the reorder lift', () => {
    const { onOpen, container } = setup();
    const chip = container.querySelector('.chip') as HTMLElement;
    chip.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
    vi.advanceTimersByTime(HOLD_TO_EDIT_MS);
    expect(onOpen).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('ItemRow left swipe to edit', () => {
  it('springs back, shows a pencil behind the row, and asks to open the item', () => {
    const onSwipeLeft = vi.fn();
    const { container } = render(ItemRow, {
      item: item({ id: 'h', name: 'Honey' }),
      onToggle: vi.fn(),
      onSwipeLeft,
      leftAction: 'edit',
    });
    expect(container.querySelector('.swipe-field.edit')).toBeTruthy();
    const { content } = swipeTo(container as HTMLElement, -150);
    expect(onSwipeLeft).toHaveBeenCalledTimes(1);
    expect(content.style.transform).not.toBe('translateX(-100%)');
  });
});
