import { render, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import ShopsSettings from './ShopsSettings.svelte';
import { ApiError } from '../lib/api';

const SHOPS = [
  { id: 'm', name: 'Market' },
  { id: 'b', name: 'Boots' },
];

function setup(over: Record<string, unknown> = {}) {
  const props = {
    shops: SHOPS,
    online: true,
    itemCount: (id: string) => (id === 'm' ? 5 : 0),
    onCreate: vi.fn(() => Promise.resolve()),
    onRename: vi.fn(() => Promise.resolve()),
    onDelete: vi.fn(() => Promise.resolve()),
    ...over,
  };
  return { props, ...render(ShopsSettings, { props }) };
}

describe('ShopsSettings', () => {
  it('lists the shops as renameable fields', () => {
    const { getByLabelText } = setup();
    expect((getByLabelText('Rename Market') as HTMLInputElement).value).toBe('Market');
    expect((getByLabelText('Rename Boots') as HTMLInputElement).value).toBe('Boots');
  });

  it('adds a shop, trimmed, and clears the field', async () => {
    const { props, getByLabelText, getByRole } = setup();
    const field = getByLabelText('New shop name') as HTMLInputElement;
    await fireEvent.input(field, { target: { value: '  Hardware ' } });
    await fireEvent.click(getByRole('button', { name: 'Add' }));
    expect(props.onCreate).toHaveBeenCalledWith('Hardware');
    await waitFor(() => expect(field.value).toBe(''));
  });

  it('says so when a name is taken', async () => {
    const { getByLabelText, getByRole, findByText } = setup({
      onCreate: vi.fn(() => Promise.reject(new ApiError(409, 'taken'))),
    });
    await fireEvent.input(getByLabelText('New shop name'), { target: { value: 'market' } });
    await fireEvent.click(getByRole('button', { name: 'Add' }));
    expect(await findByText('There’s already a shop called “market”.')).toBeTruthy();
  });

  it('renames on Enter only when the name changed', async () => {
    const { props, getByLabelText } = setup();
    const field = getByLabelText('Rename Boots');
    field.focus();
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(props.onRename).not.toHaveBeenCalled();
    field.focus();
    await fireEvent.input(field, { target: { value: 'Chemist' } });
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(props.onRename).toHaveBeenCalledWith('b', 'Chemist');
  });

  it('asks before deleting, saying where the items go', async () => {
    const { props, getByRole, findByText } = setup();
    await fireEvent.click(getByRole('button', { name: 'Delete Market' }));
    expect(props.onDelete).not.toHaveBeenCalled();
    expect(await findByText('5 items go back to the general list.')).toBeTruthy();
    await fireEvent.click(getByRole('button', { name: 'Delete Market' }));
    expect(props.onDelete).toHaveBeenCalledWith('m');
  });

  it('is read-only while offline', () => {
    const { getByLabelText, getByRole, getByText } = setup({ online: false });
    expect((getByLabelText('New shop name') as HTMLInputElement).disabled).toBe(true);
    expect((getByRole('button', { name: 'Delete Market' }) as HTMLButtonElement).disabled).toBe(true);
    expect(getByText('Shops can be changed once you’re back online.')).toBeTruthy();
  });
});

describe('ShopsSettings failures', () => {
  it('puts the old name back when a rename is refused', async () => {
    const { getByLabelText, findByText } = setup({
      onRename: vi.fn(() => Promise.reject(new ApiError(409, 'taken'))),
    });
    const field = getByLabelText('Rename Boots') as HTMLInputElement;
    field.focus();
    await fireEvent.input(field, { target: { value: 'Market' } });
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(await findByText('There’s already a shop called “Market”.')).toBeTruthy();
    expect(field.value).toBe('Boots');
  });

  it('says so when a delete fails', async () => {
    const { getByRole, findByText } = setup({
      onDelete: vi.fn(() => Promise.reject(new TypeError('offline'))),
    });
    await fireEvent.click(getByRole('button', { name: 'Delete Market' }));
    await fireEvent.click(getByRole('button', { name: 'Delete Market' }));
    expect(await findByText('Couldn’t save that. Try again in a moment.')).toBeTruthy();
  });
});
