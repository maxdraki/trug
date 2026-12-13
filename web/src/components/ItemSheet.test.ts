import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import ItemSheet from './ItemSheet.svelte';
import type { Item } from '../lib/types';

// The real list the app passes in, so the picker can never quietly offer a
// stale set of aisles.
import { WALK_ORDER } from '../lib/walkOrder';

function item(partial: Partial<Item> & { id: string; name: string }): Item {
  return {
    note: null,
    icon: null,
    category: null,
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

describe('ItemSheet', () => {
  it('saves the exact selected category string (round-trip pin)', async () => {
    const onSave = vi.fn(() => Promise.resolve());
    render(ItemSheet, {
      item: item({ id: 'x', name: 'Cat food', category: 'Other' }),
      walkOrder: WALK_ORDER,
      onSave,
      onRemove: vi.fn(),
      onClose: vi.fn(),
    });

    const select = screen.getByLabelText('Category') as HTMLSelectElement;
    await fireEvent.change(select, { target: { value: 'Pet' } });

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith('x', { note: null, category: 'Pet' });
  });

  it('offers every aisle in the walk order, including Herbs & Spices', async () => {
    render(ItemSheet, {
      item: item({ id: 'x', name: 'Oregano', category: 'Other' }),
      walkOrder: WALK_ORDER,
      onSave: vi.fn(() => Promise.resolve()),
      onRemove: vi.fn(),
      onClose: vi.fn(),
    });

    const select = screen.getByLabelText('Category') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(WALK_ORDER);
    expect(WALK_ORDER).toContain('Herbs & Spices');
  });
});

describe('ItemSheet shop picker', () => {
  const shops = [
    { id: 'm', name: 'Market' },
    { id: 'b', name: 'Boots' },
  ];

  it('is absent for a household with no shops', () => {
    const { queryByLabelText } = render(ItemSheet, {
      props: { item: item({ id: 'x', name: 'Honey' }), walkOrder: ['Other'], onSave: vi.fn(), onRemove: vi.fn(), onClose: vi.fn() },
    });
    expect(queryByLabelText('Shop')).toBeNull();
  });

  it('sends the shop only when it changed', async () => {
    const onSave = vi.fn();
    const { getByLabelText, getByRole } = render(ItemSheet, {
      props: { item: item({ id: 'x', name: 'Honey', shop_id: 'm' }), walkOrder: ['Other'], shops, onSave, onRemove: vi.fn(), onClose: vi.fn() },
    });
    expect((getByLabelText('Shop') as HTMLSelectElement).value).toBe('m');
    await fireEvent.click(getByRole('button', { name: 'Save' }));
    expect('shop_id' in onSave.mock.calls[0][1]).toBe(false);
  });

  it('moves to a shop, or back to Anywhere as null', async () => {
    const onSave = vi.fn();
    const { getByLabelText, getByRole } = render(ItemSheet, {
      props: { item: item({ id: 'x', name: 'Honey', shop_id: 'm' }), walkOrder: ['Other'], shops, onSave, onRemove: vi.fn(), onClose: vi.fn() },
    });
    await fireEvent.change(getByLabelText('Shop'), { target: { value: '' } });
    await fireEvent.click(getByRole('button', { name: 'Save' }));
    expect(onSave.mock.calls[0][1]).toMatchObject({ shop_id: null });
  });
});

describe('ItemSheet save failures', () => {
  it('keeps the sheet open and says why when the save fails', async () => {
    const { ApiError } = await import('../lib/api');
    const onClose = vi.fn();
    const onSave = vi.fn(() => Promise.reject(new ApiError(409, 'gone')));
    const { getByLabelText, getByRole, findByText } = render(ItemSheet, {
      props: { item: item({ id: 'x', name: 'Honey' }), walkOrder: ['Other'], shops: [{ id: 'm', name: 'Market' }], onSave, onRemove: vi.fn(), onClose },
    });
    await fireEvent.change(getByLabelText('Shop'), { target: { value: 'm' } });
    await fireEvent.click(getByRole('button', { name: 'Save' }));
    expect(await findByText('That shop has gone. Pick another.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('holds the shop picker while offline', () => {
    const { getByLabelText } = render(ItemSheet, {
      props: { item: item({ id: 'x', name: 'Honey' }), walkOrder: ['Other'], shops: [{ id: 'm', name: 'Market' }], online: false, onSave: vi.fn(), onRemove: vi.fn(), onClose: vi.fn() },
    });
    expect((getByLabelText('Shop') as HTMLSelectElement).disabled).toBe(true);
  });
});
