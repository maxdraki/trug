<script lang="ts">
  import type { Shop } from '../lib/types';
  import { reducedMotion } from '../lib/motion';

  /**
   * One tap between views: All, then each shop. Renders nothing until a shop
   * exists, so a household with no shops sees the app exactly as before.
   */
  let {
    shops,
    view,
    onSelect,
  }: { shops: Shop[]; view: string | null; onSelect: (shopId: string | null) => void } = $props();

  const choices = $derived([{ id: null, name: 'All' }, ...shops] as { id: string | null; name: string }[]);

  // A long row scrolls sideways with its scrollbar hidden, so the edges fade
  // where more chips sit out of sight: the only hint that the row goes on.
  let nav = $state<HTMLElement>();
  let moreStart = $state(false);
  let moreEnd = $state(false);
  // Sub-pixel scroll positions never quite reach the end; allow a pixel.
  const SLOP = 1;

  function measure() {
    if (!nav) return;
    moreStart = nav.scrollLeft > SLOP;
    moreEnd = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - SLOP;
  }

  // Re-measure when the strip or any chip resizes: rotation, a shop added or
  // renamed, a late web font. The strip's own box rarely changes width, so the
  // chips are watched too.
  $effect(() => {
    void choices;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    nav.querySelectorAll('.chip').forEach((chip) => ro.observe(chip));
    return () => ro.disconnect();
  });

  // The view you're in is always on screen: a remembered view far down the
  // row on load, or one picked from the edge of the strip. Centred, so it never
  // sits under an edge fade. It scrolls only when the view itself changes, so a
  // background refresh never yanks a row someone is browsing. The first scroll
  // (page load, or shops arriving after it) jumps; after that it glides. If the
  // row is hidden (last shop deleted) and comes back, it glides too: harmless.
  let scrolledTo: string | null | undefined = undefined;
  $effect(() => {
    const want = view;
    const present = want === null || shops.some((s) => s.id === want);
    if (!nav || !present || want === scrolledTo) return;
    const on = nav.querySelector('.chip.on');
    if (!on) return;
    const glide = scrolledTo !== undefined && !reducedMotion();
    on.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: glide ? 'smooth' : 'auto' });
    scrolledTo = want;
  });
</script>

{#if shops.length}
  <nav
    class="shops"
    class:more-start={moreStart}
    class:more-end={moreEnd}
    aria-label="Shops"
    bind:this={nav}
    onscroll={measure}
  >
    {#each choices as choice (choice.id ?? '')}
      <button
        type="button"
        class="chip"
        class:on={choice.id === view}
        aria-pressed={choice.id === view}
        onclick={() => onSelect(choice.id)}
      >
        {choice.name}
      </button>
    {/each}
  </nav>
{/if}

<style>
  .shops {
    flex: 0 0 auto;
    display: flex;
    gap: 8px;
    /* No end padding: a scroller drops it at the far end in some engines.
       The ::after spacer below gives the last chip its gutter instead. */
    padding: 0 0 10px var(--app-gutter);
    overflow-x: auto;
    scrollbar-width: none;
    /* Keyboard focus scrolls a chip clear of the edge fades. */
    scroll-padding-inline: var(--app-gutter);
    -webkit-overflow-scrolling: touch;
  }
  /* Fade a gutter's width at whichever edge hides more chips. The mask is
     alpha-only, so it works on every flavour with no colour of its own. */
  .shops.more-start {
    mask-image: linear-gradient(to right, transparent, black var(--app-gutter));
  }
  .shops.more-end {
    mask-image: linear-gradient(to left, transparent, black var(--app-gutter));
  }
  .shops.more-start.more-end {
    mask-image: linear-gradient(
      to right,
      transparent,
      black var(--app-gutter),
      black calc(100% - var(--app-gutter)),
      transparent
    );
  }
  .shops::-webkit-scrollbar {
    display: none;
  }
  .shops::after {
    content: '';
    flex: 0 0 calc(var(--app-gutter) - 8px);
  }
  .chip {
    flex: 0 0 auto;
    min-height: 34px;
    padding: 6px 14px;
    border: var(--hairline);
    border-radius: 999px;
    background: transparent;
    /* Label stays ink, never accent: accent text fails 4.5:1 on Latte for most
       accents (see RecentsGrid's .pill). The accent rides the border and fill. */
    color: var(--ctp-subtext1);
    font: inherit;
    font-size: var(--row-note-size);
    font-weight: 500;
    line-height: 1.2;
    white-space: nowrap;
    max-width: 14em;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  /* Inverted ink, not an accent tint: the shortcut pills just below are accent
     tints, and the view you're in must not read as one more thing to add. */
  .chip.on {
    border-color: var(--ctp-text);
    background: var(--ctp-text);
    color: var(--ctp-base);
    font-weight: 600;
  }
</style>
