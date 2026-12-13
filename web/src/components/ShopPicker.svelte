<script lang="ts">
  import { ApiError } from '../lib/api';
  import type { Item, Shop } from '../lib/types';
  import Icon from './Icon.svelte';

  /**
   * Where to buy this? Opened by a left swipe once the household has shops.
   * One tap moves the item and closes; the current shop is marked. Moving is
   * live-only (it rewrites what the item remembers), so it waits for a
   * connection, and a failure keeps the sheet open and says why.
   */
  let {
    item,
    shops,
    online = true,
    onPick,
    onClose,
  }: {
    item: Item;
    shops: Shop[];
    online?: boolean;
    onPick: (id: string, fields: { shop_id: string | null }) => Promise<void> | void;
    onClose: () => void;
  } = $props();

  // Focus the current choice, so a keyboard or switch user starts where the item is.
  let sheet = $state<HTMLElement>();
  $effect(() => {
    (sheet?.querySelector('.choice.on') as HTMLElement | null)?.focus();
  });

  const choices = $derived([{ id: null, name: 'Anywhere' }, ...shops] as { id: string | null; name: string }[]);
  let busy = $state(false);
  let error = $state<string | null>(null);

  async function pick(shopId: string | null) {
    if (shopId === (item.shop_id ?? null)) {
      onClose();
      return;
    }
    busy = true;
    error = null;
    try {
      await onPick(item.id, { shop_id: shopId });
      onClose();
    } catch (err) {
      console.error(`[trug] could not move ${item.name} to a shop`, err);
      error =
        err instanceof ApiError && err.status === 409
          ? 'That shop has gone. Pick another.'
          : 'Couldn’t move it. Check your connection and try again.';
    } finally {
      busy = false;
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
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="shop-picker-title" bind:this={sheet}>
  <div class="grip" aria-hidden="true"></div>
  <h2 id="shop-picker-title">Where to buy {item.name}?</h2>
  <div class="choices">
    {#each choices as choice (choice.id ?? '')}
      {@const current = choice.id === (item.shop_id ?? null)}
      <button
        type="button"
        class="choice"
        class:on={current}
        data-shop={choice.id ?? ''}
        aria-pressed={current}
        disabled={busy || !online}
        onclick={() => pick(choice.id)}
      >
        {#if choice.id}<Icon name="building-store" size={18} stroke={1.75} />{/if}
        <span>{choice.name}</span>
        {#if current}<span class="tick"><Icon name="check" size={18} stroke={2} /></span>{/if}
      </button>
    {/each}
  </div>
  {#if !online}<p class="hint">Shops can be changed once you’re back online.</p>{/if}
  {#if error}<p class="hint error" role="status">{error}</p>{/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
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
  .choices {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 0 14px;
    border: var(--hairline);
    border-radius: var(--radius);
    background: var(--ctp-mantle);
    color: var(--ctp-text);
    font: inherit;
    font-size: 16px;
    text-align: left;
    cursor: pointer;
  }
  .choice.on {
    border-color: var(--ctp-text);
    font-weight: 600;
  }
  .choice:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .choice:focus-visible {
    outline: none;
    border-color: var(--accent);
  }
  .tick {
    margin-left: auto;
    display: inline-flex;
  }
  .hint {
    margin: 0;
    font-size: 13px;
    color: var(--ctp-subtext0);
  }
  .hint.error {
    color: var(--ctp-red);
  }
</style>
