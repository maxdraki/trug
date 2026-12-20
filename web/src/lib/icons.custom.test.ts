import { describe, it, expect } from 'vitest';
import custom from '../../scripts/custom-icons.json';
import { ICONS } from './icons';

// Trug's own grocery icons live in scripts/custom-icons.json as slug -> path
// list, and reach the app only through the generated map. A slug added there
// and never regenerated would render as an empty chip.
describe('custom grocery icons', () => {
  const icons: Record<string, string[]> = custom;
  const slugs = Object.keys(icons);

  it('has the whole set', () => {
    expect(slugs.length).toBe(28);
  });

  it.each(slugs)('%s is in the generated map, path for path', (slug) => {
    expect(ICONS[slug]).toBe(icons[slug].map((d) => `<path d="${d}" />`).join(''));
  });

  it.each(slugs)('%s starts every path inside the 3–21 live area', (slug) => {
    // Only each path's absolute first move is checked: later segments are
    // relative, so this is a floor, not a proof.
    for (const d of icons[slug]) {
      const m = /^M(-?[\d.]+) (-?[\d.]+)/.exec(d);
      expect(m, `${slug}: path must start with an absolute move`).not.toBeNull();
      for (const v of [Number(m![1]), Number(m![2])]) {
        expect(v).toBeGreaterThanOrEqual(3);
        expect(v).toBeLessThanOrEqual(21);
      }
    }
  });
});
