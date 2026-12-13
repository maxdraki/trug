<script lang="ts">
  // Matches the server's cap (repo.SHOP_NAME_MAX): a shop's name is a chip label.
  const SHOP_NAME_MAX = 32;
  import Icon from './Icon.svelte';
  import { ApiError } from '../lib/api';
  import type { Shop } from '../lib/types';

  /**
   * Settings → Shops: add, rename and delete the household's shops. Live-only,
   * so read-only offline. Deleting asks first, because it untags every item in
   * the shop and there is no undo (docs/superpowers/specs/2026-12-13-shops.md).
   */
  let {
    shops,
    online,
    itemCount,
    onCreate,
    onRename,
    onDelete,
  }: {
    shops: Shop[];
    online: boolean;
    /** How many items (shelf and basket) the shop holds, for the delete warning. */
    itemCount: (shopId: string) => number;
    onCreate: (name: string) => Promise<unknown>;
    onRename: (id: string, name: string) => Promise<unknown>;
    onDelete: (id: string) => Promise<unknown>;
  } = $props();

  let newName = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let confirming = $state<string | null>(null);

  function explain(err: unknown, name: string): string {
    if (err instanceof ApiError && err.status === 409) return `There’s already a shop called “${name}”.`;
    if (err instanceof ApiError && err.status === 404) return 'That shop has already gone.';
    return 'Couldn’t save that. Try again in a moment.';
  }

  async function run(name: string, action: () => Promise<unknown>): Promise<boolean> {
    busy = true;
    error = null;
    try {
      await action();
      return true;
    } catch (err) {
      console.error('[trug] shop change failed', err);
      error = explain(err, name);
      return false;
    } finally {
      busy = false;
    }
  }

  async function create() {
    const name = newName.trim();
    if (!name) return;
    if (await run(name, () => onCreate(name))) newName = '';
  }

  async function rename(shop: Shop, input: HTMLInputElement) {
    const name = input.value.trim();
    if (!name || name === shop.name) {
      input.value = shop.name;
      return;
    }
    if (!(await run(name, () => onRename(shop.id, name)))) input.value = shop.name;
  }

  async function remove(shop: Shop) {
    if (confirming !== shop.id) {
      confirming = shop.id;
      return;
    }
    confirming = null;
    await run(shop.name, () => onDelete(shop.id));
  }

  const confirmingCount = $derived(confirming ? itemCount(confirming) : 0);

  // A shop deleted elsewhere while armed: nothing left to confirm.
  $effect(() => {
    if (confirming && !shops.some((s) => s.id === confirming)) confirming = null;
  });
</script>

{#if !online}<p class="hint">Shops can be changed once you’re back online.</p>{/if}

{#if shops.length}
  <ul class="shops">
    {#each shops as shop (shop.id)}
      <li class="shop">
        <input
          type="text"
          value={shop.name}
          maxlength={SHOP_NAME_MAX}
          aria-label="Rename {shop.name}"
          disabled={!online || busy}
          onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          onblur={(e) => rename(shop, e.currentTarget as HTMLInputElement)}
        />
        <button
          type="button"
          class="revoke"
          class:armed={confirming === shop.id}
          aria-label="Delete {shop.name}"
          aria-describedby={confirming === shop.id ? `shop-confirm-${shop.id}` : undefined}
          disabled={!online || busy}
          onclick={() => remove(shop)}
          onblur={() => confirming === shop.id && (confirming = null)}
          onkeydown={(e) => e.key === 'Escape' && (confirming = null)}
        >
          {#if confirming === shop.id}delete?{:else}<Icon name="x" size={16} stroke={2} />{/if}
        </button>
      </li>
      {#if confirming === shop.id}
        <li class="hint" id="shop-confirm-{shop.id}" role="status">
          {confirmingCount === 0
            ? 'Nothing is in this shop right now.'
            : `${confirmingCount} item${confirmingCount === 1 ? '' : 's'} go${confirmingCount === 1 ? 'es' : ''} back to the general list.`}
        </li>
      {/if}
    {/each}
  </ul>
{:else}
  <p class="hint">Add a shop to keep a separate view of what you buy there, like a market or a chemist.</p>
{/if}

<div class="add-row">
  <input
    type="text"
    bind:value={newName}
    placeholder="+ add a shop"
    maxlength={SHOP_NAME_MAX}
    aria-label="New shop name"
    autocapitalize="words"
    disabled={!online || busy}
    onkeydown={(e) => e.key === 'Enter' && create()}
  />
  <button type="button" class="primary" onclick={create} disabled={!online || busy || !newName.trim()}>
    Add
  </button>
</div>
{#if error}<p class="hint error">{error}</p>{/if}

<style>
  .shops {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .shop {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  input {
    flex: 1 1 auto;
    min-width: 0;
    padding: 10px 12px;
    font-size: 16px;
    border-radius: var(--radius);
    border: var(--hairline);
    background: var(--ctp-mantle);
    color: var(--ctp-text);
  }
  input:focus {
    outline: none;
    border-color: var(--accent);
  }
  input:disabled {
    opacity: 0.6;
  }
  .add-row {
    display: flex;
    gap: 10px;
    align-items: center;
    margin-top: 8px;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--ctp-subtext0);
  }
  .hint.error {
    color: var(--ctp-red);
  }
  button {
    border: none;
    border-radius: var(--radius);
    cursor: pointer;
    font: inherit;
  }
  .primary:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .revoke:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .primary {
    flex: 0 0 auto;
    padding: 11px 18px;
    font-size: 15px;
    background: var(--accent);
    color: var(--ctp-crust);
    font-weight: 600;
  }
  .revoke {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    background: none;
    color: var(--ctp-subtext0);
  }
  .revoke:hover:not(:disabled) {
    background: var(--ctp-surface0);
    color: var(--ctp-text);
  }
  .revoke.armed {
    width: auto;
    padding: 0 8px;
    color: var(--ctp-red);
    font-size: 12px;
    font-weight: 600;
  }
</style>
