<script lang="ts">
  import { untrack } from 'svelte';
  import { ApiError } from '../lib/api';
  import type { Item, Shop } from '../lib/types';

  let {
    item,
    walkOrder,
    shops = [],
    online = true,
    onSave,
    onRemove,
    onClose,
  }: {
    item: Item;
    walkOrder: string[];
    shops?: Shop[];
    /** Moving an item to a shop is live-only, so the picker waits for a connection. */
    online?: boolean;
    onSave: (
      id: string,
      fields: { note?: string | null; category?: string; shop_id?: string | null },
    ) => Promise<void> | void;
    /** Takes the whole row, not its id: deleting one also retires its
     *  catalogue shortcut, and the undo has to re-add it by name and note. */
    onRemove: (item: Item) => void;
    onClose: () => void;
  } = $props();

  // Seed the editable fields once from the item; the sheet is re-mounted per
  // item (keyed by id in ListView), so we intentionally capture initial values.
  let note = $state(untrack(() => item.note ?? ''));
  let category = $state(untrack(() => item.category ?? 'Other'));
  // '' stands for "Anywhere" (a select's value is a string).
  let shop = $state(untrack(() => item.shop_id ?? ''));
  let saving = $state(false);
  let error = $state<string | null>(null);

  async function save() {
    saving = true;
    error = null;
    try {
      // Send the shop only when it changed: setting it is remembered for next
      // time, and saving a note is not a choice about where to buy it.
      const shopId = shop || null;
      const shopChange = shopId !== (item.shop_id ?? null) ? { shop_id: shopId } : {};
      await onSave(item.id, { note: note.trim() || null, category, ...shopChange });
      onClose();
    } catch (err) {
      // Keep the sheet open with the edit intact, and say why.
      console.error(`[trug] could not save ${item.name}`, err);
      error =
        err instanceof ApiError && err.status === 409
          ? 'That shop has gone. Pick another.'
          : 'Couldn’t save that. Check your connection and try again.';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onClose()} />

<div
  class="backdrop"
  role="button"
  tabindex="-1"
  aria-label="Close"
  onclick={onClose}
  onkeydown={(e) => e.key === 'Escape' && onClose()}
></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label="Edit {item.name}">
  <div class="grip" aria-hidden="true"></div>
  <h2>{item.name}</h2>

  <label>
    <span>Note</span>
    <input type="text" bind:value={note} placeholder="e.g. the big one" />
  </label>

  <label>
    <span>Category</span>
    <select bind:value={category}>
      {#each walkOrder as cat (cat)}
        <option value={cat}>{cat}</option>
      {/each}
    </select>
  </label>

  {#if shops.length}
    <label>
      <span>Shop</span>
      <select bind:value={shop} disabled={!online}>
        <option value="">Anywhere</option>
        {#each shops as s (s.id)}
          <option value={s.id}>{s.name}</option>
        {/each}
      </select>
    </label>
  {/if}

  {#if shops.length && !online}<p class="hint">Shops can be changed once you’re back online.</p>{/if}
  {#if error}<p class="hint error" role="status">{error}</p>{/if}

  <div class="actions">
    <button class="danger" type="button" onclick={() => { onRemove(item); onClose(); }}>Delete</button>
    <div class="spacer"></div>
    <button class="ghost" type="button" onclick={onClose}>Cancel</button>
    <button class="primary" type="button" onclick={save} disabled={saving}>Save</button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    /* Above the footer add-bar so it swallows pointer events while the modal is
       open — the footer input can no longer intercept clicks on the sheet. */
    z-index: 200;
    background: color-mix(in srgb, var(--shadow-tint) 45%, transparent);
    border: none;
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 201;
    max-width: 640px;
    margin: 0 auto;
    /* Never taller than the viewport, and scroll internally so the action row
       stays reachable even on short screens / with the keyboard up. */
    max-height: calc(100svh - 24px);
    overflow-y: auto;
    padding: 8px 20px calc(24px + env(safe-area-inset-bottom));
    background: var(--ctp-base);
    border-radius: var(--radius) var(--radius) 0 0;
    border-top: var(--hairline);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .grip {
    width: 32px;
    height: 3px;
    border-radius: 2px;
    background: var(--ctp-surface1);
    margin: 8px auto 0;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--ctp-text);
  }
  .hint {
    margin: 0;
    font-size: 13px;
    color: var(--ctp-subtext0);
  }
  .hint.error {
    color: var(--ctp-red);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label span {
    font-size: 13px;
    color: var(--ctp-subtext0);
  }
  input,
  select {
    padding: 12px 14px;
    font-size: 16px;
    border-radius: var(--radius);
    border: var(--hairline);
    background: var(--ctp-mantle);
    color: var(--ctp-text);
  }
  input:focus,
  select:focus {
    outline: none;
    border-color: var(--accent);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }
  .spacer {
    flex: 1 1 auto;
  }
  button {
    padding: 11px 18px;
    font-size: 15px;
    border-radius: var(--radius);
    border: none;
    cursor: pointer;
  }
  .primary {
    background: var(--accent);
    color: var(--ctp-crust);
    font-weight: 600;
  }
  .primary:disabled {
    opacity: 0.6;
  }
  .ghost {
    background: var(--ctp-surface0);
    color: var(--ctp-text);
  }
  .danger {
    background: none;
    color: var(--ctp-red);
  }
</style>
