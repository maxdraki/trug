import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createStore, VIEW_KEY, VIEW_SEEN_KEY, VIEW_IDLE_MS } from './store.svelte';
import { OpQueue } from './opqueue';
import { clearSnapshot } from './snapshot';
import { readStored, writeStored } from './safeStorage';
import type { Item, ListResponse, Shop } from './types';

beforeEach(() => {
  clearSnapshot();
  writeStored(VIEW_KEY, null);
  writeStored(VIEW_SEEN_KEY, null);
});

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

let dbSeq = 0;
const freshQueue = () => new OpQueue(`store-shops-test-${dbSeq++}`);

const MARKET: Shop = { id: 's-market', name: 'Market' };
const BOOTS: Shop = { id: 's-boots', name: 'Boots' };

function listWith(items: Item[], shops: Shop[] = [MARKET, BOOTS]): ListResponse {
  return {
    active: { Other: items.filter((i) => i.status === 'active') },
    checked: items.filter((i) => i.status === 'checked'),
    shops,
  };
}

function fakeApi(list: ListResponse, overrides: Record<string, unknown> = {}) {
  return {
    list: vi.fn(() => Promise.resolve(list)),
    addItem: vi.fn((body: { id: string; name: string }) =>
      Promise.resolve({ item: item({ id: body.id, name: body.name }), created: true }),
    ),
    setStatus: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    clearChecked: vi.fn(),
    createShop: vi.fn(),
    renameShop: vi.fn(),
    deleteShop: vi.fn(),
    ...overrides,
  } as any;
}

const names = (store: ReturnType<typeof createStore>) =>
  store.groups.flatMap((g) => g.items).map((i) => i.name);

const ROWS = [
  item({ id: 'honey', name: 'Honey', shop_id: MARKET.id }),
  item({ id: 'milk', name: 'Milk' }),
  item({ id: 'socks', name: 'Socks', shop_id: BOOTS.id, status: 'checked' }),
  item({ id: 'bread', name: 'Bread', status: 'checked' }),
];

async function loaded(overrides: Record<string, unknown> = {}) {
  const api = fakeApi(listWith(ROWS), overrides);
  const store = createStore({ api, queue: freshQueue(), walkOrder: ['Other'] });
  await store.refresh();
  return { api, store };
}

describe('shops in the store', () => {
  it('refresh loads shops and starts in the All view showing everything', async () => {
    const { store } = await loaded();
    expect(store.shops).toEqual([MARKET, BOOTS]);
    expect(store.view).toBeNull();
    expect(names(store).sort()).toEqual(['Honey', 'Milk']);
    expect(store.checked.map((i) => i.name).sort()).toEqual(['Bread', 'Socks']);
  });

  it('a shop view shows only that shop, shelf and basket, and is remembered', async () => {
    const { store } = await loaded();
    store.setView(BOOTS.id);
    expect(names(store)).toEqual([]);
    expect(store.checked.map((i) => i.name)).toEqual(['Socks']);
    expect(store.allChecked).toHaveLength(2);
    expect(store.allActive.map((i) => i.name).sort()).toEqual(['Honey', 'Milk']);
    expect(readStored(VIEW_KEY)).toBe(BOOTS.id);
    store.setView(null);
    expect(readStored(VIEW_KEY)).toBeNull();
  });

  it('boots into the remembered view, and falls back to All when the shop is gone', async () => {
    writeStored(VIEW_KEY, 'gone');
    const { store } = await loaded();
    expect(store.view).toBeNull();
    writeStored(VIEW_KEY, MARKET.id);
    const again = createStore({ api: fakeApi(listWith(ROWS)), queue: freshQueue(), walkOrder: ['Other'] });
    await again.refresh();
    expect(again.view).toBe(MARKET.id);
    expect(names(again)).toEqual(['Honey']);
  });

  it('shop_removed untags local items and drops a view of that shop', async () => {
    const { store } = await loaded();
    store.setView(MARKET.id);
    store.applyEvent('shop_removed', { id: MARKET.id });
    expect(store.shops).toEqual([BOOTS]);
    expect(store.view).toBeNull();
    const honey = store.groups.flatMap((g) => g.items).find((i) => i.id === 'honey')!;
    expect(honey.shop_id).toBeNull();
  });

  it('shop_added and shop_updated upsert by id', async () => {
    const { store } = await loaded();
    store.applyEvent('shop_added', { id: 's-hw', name: 'Hardware' });
    store.applyEvent('shop_updated', { id: MARKET.id, name: 'Farmers market' });
    expect(store.shops.map((s) => s.name)).toEqual(['Farmers market', 'Boots', 'Hardware']);
  });

  it('adding in a shop view tags the add with that shop', async () => {
    const { api, store } = await loaded();
    store.setView(MARKET.id);
    const p = store.add('Jam');
    expect(names(store)).toContain('Jam');
    await p;
    expect(api.addItem.mock.calls[0][0]).toMatchObject({ name: 'Jam', shop_id: MARKET.id });
  });

  it('adding in All sends no shop_id at all, so the sticky rule applies', async () => {
    const { api, store } = await loaded();
    await store.add('Jam');
    expect('shop_id' in api.addItem.mock.calls[0][0]).toBe(false);
  });

  it('an undo replay carries the original shop and restore, whatever the view', async () => {
    const { api, store } = await loaded();
    store.setView(MARKET.id);
    await store.add('Bread', undefined, { shopId: null, restore: true });
    expect(api.addItem.mock.calls[0][0]).toMatchObject({ name: 'Bread', shop_id: null, restore: true });
  });

  it('a cold boot from the snapshot keeps its shops and view', async () => {
    const { store } = await loaded();
    store.setView(MARKET.id);
    store.dispose(); // flushes nothing; refresh() already persisted immediately
    const offline = createStore({
      api: fakeApi(listWith([]), { list: vi.fn(() => Promise.reject(new TypeError('offline'))) }),
      queue: freshQueue(),
      walkOrder: ['Other'],
    });
    expect(offline.shops).toEqual([MARKET, BOOTS]);
    expect(offline.view).toBe(MARKET.id);
    expect(names(offline)).toEqual(['Honey']);
  });

  it('counts a shop\'s items whatever the current view', async () => {
    const { store } = await loaded();
    store.setView(BOOTS.id);
    expect(store.shopItemCount(MARKET.id)).toBe(1);
    expect(store.shopItemCount(BOOTS.id)).toBe(1);
  });

  it('shop management calls the API and applies the result', async () => {
    const { api, store } = await loaded({
      createShop: vi.fn(() => Promise.resolve({ id: 's-hw', name: 'Hardware' })),
      renameShop: vi.fn(() => Promise.resolve({ id: BOOTS.id, name: 'Chemist' })),
      deleteShop: vi.fn(() => Promise.resolve(1)),
    });
    await store.createShop('Hardware');
    await store.renameShop(BOOTS.id, 'Chemist');
    await store.deleteShop(MARKET.id);
    expect(api.createShop).toHaveBeenCalledWith('Hardware');
    expect(store.shops).toEqual([
      { id: BOOTS.id, name: 'Chemist' },
      { id: 's-hw', name: 'Hardware' },
    ]);
    expect(store.groups.flatMap((g) => g.items).find((i) => i.id === 'honey')!.shop_id).toBeNull();
  });

  it('keeps a remembered view through a boot with no snapshot, until refresh judges it', async () => {
    writeStored(VIEW_KEY, MARKET.id);
    const store = createStore({ api: fakeApi(listWith(ROWS)), queue: freshQueue(), walkOrder: ['Other'] });
    expect(store.view).toBe(MARKET.id);
    await store.refresh();
    expect(store.view).toBe(MARKET.id);
    expect(names(store)).toEqual(['Honey']);
  });

  it('a queued add made in a shop view is still tagged after a refresh', async () => {
    const queue = freshQueue();
    const api = fakeApi(listWith(ROWS), {
      addItem: vi.fn(() => Promise.reject(new TypeError('offline'))),
    });
    const store = createStore({ api, queue, walkOrder: ['Other'] });
    await store.refresh();
    store.setView(MARKET.id);
    await store.add('Jam');
    await store.refresh();
    expect(names(store).sort()).toEqual(['Honey', 'Jam']);
  });

  it('a queued add naming a since-deleted shop shows as general', async () => {
    const queue = freshQueue();
    const api = fakeApi(listWith(ROWS), {
      addItem: vi.fn(() => Promise.reject(new TypeError('offline'))),
    });
    const store = createStore({ api, queue, walkOrder: ['Other'] });
    await store.refresh();
    store.setView(MARKET.id);
    await store.add('Jam');
    api.list.mockResolvedValue(listWith(ROWS, [BOOTS]));
    await store.refresh();
    expect(store.view).toBeNull();
    const jam = store.groups.flatMap((g) => g.items).find((i) => i.name === 'Jam')!;
    expect(jam.shop_id).toBeNull();
  });

  it('typing a name already listed elsewhere moves it in a shop view, and leaves it in All', async () => {
    const { store } = await loaded({ addItem: vi.fn(() => new Promise(() => {})) });
    const honey = () => store.groups.flatMap((g) => g.items).find((i) => i.id === 'honey');
    void store.add('Honey');
    expect(honey()!.shop_id).toBe(MARKET.id);
    store.setView(BOOTS.id);
    void store.add('Honey');
    expect(honey()!.shop_id).toBe(BOOTS.id);
  });

  it('the snapshot follows shop events', async () => {
    const { store } = await loaded();
    store.applyEvent('shop_added', { id: 's-hw', name: 'Hardware' });
    store.applyEvent('shop_removed', { id: MARKET.id });
    await new Promise((r) => setTimeout(r, 600)); // let the debounced write land
    const offline = createStore({
      api: fakeApi(listWith([])),
      queue: freshQueue(),
      walkOrder: ['Other'],
    });
    expect(offline.shops).toEqual([BOOTS, { id: 's-hw', name: 'Hardware' }]);
  });
});

// A shop view left over from last week's trip is a trap: the app opens on
// "Nothing for Boots" and the next "milk" typed goes to Boots. After a few hours
// away, the app comes back to All.
describe('store view after time away', () => {
  const make = () => createStore({ api: fakeApi(listWith([])), queue: freshQueue(), walkOrder: ['Other'] });

  it('opens on All when the shop view was last seen hours ago', () => {
    writeStored(VIEW_KEY, MARKET.id);
    writeStored(VIEW_SEEN_KEY, String(Date.now() - VIEW_IDLE_MS - 1000));
    expect(make().view).toBeNull();
    expect(readStored(VIEW_KEY)).toBeNull();
  });

  it('keeps the shop view after a short break', () => {
    writeStored(VIEW_KEY, MARKET.id);
    writeStored(VIEW_SEEN_KEY, String(Date.now() - 60_000));
    expect(make().view).toBe(MARKET.id);
  });

  it('comes back to All when the app returns from hours in the background', () => {
    const store = make();
    store.setView(MARKET.id);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(now);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    clock.mockReturnValue(now + VIEW_IDLE_MS + 1000);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.view).toBeNull();
    clock.mockRestore();
    store.dispose();
  });
});
