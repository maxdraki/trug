import { render, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { tick } from 'svelte';
import ShopChips from './ShopChips.svelte';

const SHOPS = [
  { id: 'm', name: 'Market' },
  { id: 'b', name: 'Boots' },
];

describe('ShopChips', () => {
  it('renders nothing at all for a household with no shops', () => {
    const { container } = render(ShopChips, { props: { shops: [], view: null, onSelect: vi.fn() } });
    expect(container.querySelector('nav')).toBeNull();
  });

  it('offers All then each shop, marking the current view', () => {
    const { getAllByRole } = render(ShopChips, { props: { shops: SHOPS, view: 'm', onSelect: vi.fn() } });
    const chips = getAllByRole('button');
    expect(chips.map((c) => c.textContent?.trim())).toEqual(['All', 'Market', 'Boots']);
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  });

  it('selects a shop, or All as null', async () => {
    const onSelect = vi.fn();
    const { getByRole } = render(ShopChips, { props: { shops: SHOPS, view: 'm', onSelect } });
    await fireEvent.click(getByRole('button', { name: 'Boots' }));
    await fireEvent.click(getByRole('button', { name: 'All' }));
    expect(onSelect.mock.calls).toEqual([['b'], [null]]);
  });

  describe('lots of shops', () => {
    const MANY = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: `Shop ${i}` }));
    let calls: { el: Element; opts: unknown }[];
    beforeEach(() => {
      calls = [];
      // jsdom has no layout, so no scrollIntoView; record what would scroll.
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        configurable: true,
        value(this: Element, opts: unknown) {
          calls.push({ el: this, opts });
        },
      });
    });
    afterEach(() => {
      delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
    });

    /** Fake an overflowing row: 1000px of chips in a 300px strip. */
    function overflow(nav: HTMLElement, scrollLeft: number) {
      Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 1000 });
      Object.defineProperty(nav, 'clientWidth', { configurable: true, value: 300 });
      nav.scrollLeft = scrollLeft;
    }

    it('brings a remembered view far down the row into sight on load', async () => {
      render(ShopChips, { props: { shops: MANY, view: 's10', onSelect: vi.fn() } });
      await tick();
      expect(calls.map((c) => c.el.textContent?.trim())).toContain('Shop 10');
      // Centred, clear of the edge fades; a jump on load, not a glide.
      expect(calls.at(-1)?.opts).toMatchObject({ inline: 'center', behavior: 'auto' });
    });

    it('keeps the chosen chip in sight when the view changes', async () => {
      const { rerender } = render(ShopChips, { props: { shops: MANY, view: null, onSelect: vi.fn() } });
      await tick();
      calls = [];
      await rerender({ shops: MANY, view: 's7', onSelect: vi.fn() });
      await tick();
      expect(calls.at(-1)?.el.textContent?.trim()).toBe('Shop 7');
    });

    it('does not yank the row back when the shops refresh but the view is unchanged', async () => {
      const { rerender } = render(ShopChips, { props: { shops: MANY, view: 's7', onSelect: vi.fn() } });
      await tick();
      calls = [];
      await rerender({ shops: MANY.map((s) => ({ ...s })), view: 's7', onSelect: vi.fn() });
      await tick();
      expect(calls).toEqual([]);
    });

    it('jumps, not glides, when the shops arrive after the page has loaded', async () => {
      const { rerender } = render(ShopChips, { props: { shops: [], view: 's10', onSelect: vi.fn() } });
      await tick();
      await rerender({ shops: MANY, view: 's10', onSelect: vi.fn() });
      await tick();
      expect(calls.at(-1)?.el.textContent?.trim()).toBe('Shop 10');
      expect(calls.at(-1)?.opts).toMatchObject({ behavior: 'auto' });
    });

    it('fades the edge that has more chips behind it, and only that edge', async () => {
      const { container } = render(ShopChips, { props: { shops: MANY, view: null, onSelect: vi.fn() } });
      const nav = container.querySelector('nav') as HTMLElement;

      overflow(nav, 0);
      await fireEvent.scroll(nav);
      expect([nav.classList.contains('more-start'), nav.classList.contains('more-end')]).toEqual([false, true]);

      overflow(nav, 300);
      await fireEvent.scroll(nav);
      expect([nav.classList.contains('more-start'), nav.classList.contains('more-end')]).toEqual([true, true]);

      overflow(nav, 700);
      await fireEvent.scroll(nav);
      expect([nav.classList.contains('more-start'), nav.classList.contains('more-end')]).toEqual([true, false]);
    });

    it('shows no fade when every chip fits', async () => {
      const { container } = render(ShopChips, { props: { shops: SHOPS, view: null, onSelect: vi.fn() } });
      const nav = container.querySelector('nav') as HTMLElement;
      await fireEvent.scroll(nav);
      expect(nav.className).not.toMatch(/more-/);
    });
  });
});
