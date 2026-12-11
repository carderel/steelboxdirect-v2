/**
 * RESPONSIVE IMAGES (audit item 14b, 2026-12-09). The srcset ceiling, the phone step, and the rule
 * that the Markdown plugin only touches images Astro will optimize and never makes one lazy.
 */
import { describe, it, expect } from 'vitest';
import {
  RESPONSIVE_MAX,
  RESPONSIVE_STEPS,
  POST_BODY_SIZES,
  responsiveWidths,
  responsiveImage,
  rehypeResponsiveImages,
} from './responsiveImages.mjs';

type Node = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[] };

const img = (src: string, extra: Record<string, unknown> = {}): Node => ({
  type: 'element',
  tagName: 'img',
  properties: { src, alt: 'x', ...extra },
  children: [],
});
const tree = (...children: Node[]): Node => ({ type: 'root', children: [{ type: 'element', tagName: 'p', properties: {}, children }] });
const run = (t: Node, paths: string[]) => rehypeResponsiveImages()(t, { data: { imagePaths: new Set(paths) } });

describe('responsiveWidths', () => {
  it('never offers more than 1400 px and always offers the 800 px phone step', () => {
    expect(RESPONSIVE_MAX).toBe(1400);
    expect(RESPONSIVE_STEPS).toContain(800);
    for (const max of [900, 1000, 1200, 1600, 1800, 2816]) {
      const w = responsiveWidths(max);
      expect(Math.max(...w)).toBeLessThanOrEqual(RESPONSIVE_MAX);
      expect(w).toEqual([...w].sort((a, b) => a - b));
      expect(new Set(w).size).toBe(w.length);
    }
    expect(responsiveWidths(1800)).toEqual([480, 800, 1200, 1400]);
    expect(responsiveWidths(1000)).toEqual([480, 800, 1000]);
    expect(responsiveWidths(960)).toEqual([480, 800, 960]);
  });

  it('responsiveImage caps the fallback width and gives a sizes', () => {
    expect(responsiveImage(1800)).toEqual({
      width: 1400,
      widths: [480, 800, 1200, 1400],
      sizes: '(max-width: 960px) 100vw, 1400px',
    });
    expect(responsiveImage(1000, '50vw').sizes).toBe('50vw');
  });
});

describe('rehypeResponsiveImages', () => {
  it('adds width, widths and sizes to an optimized Markdown image', () => {
    const t = tree(img('../../assets/photos/blog/a.jpg', { loading: 'eager' }));
    run(t, ['../../assets/photos/blog/a.jpg']);
    const p = t.children![0].children![0].properties!;
    expect(p.width).toBe(RESPONSIVE_MAX);
    expect(p.widths).toEqual([480, 800, 1200, 1400]);
    expect(p.sizes).toBe(POST_BODY_SIZES);
    // The owner rule: no lazy loading. This plugin must leave loading exactly as it found it.
    expect(p.loading).toBe('eager');
  });

  it('leaves remote and /public images alone, so no invalid widths attribute ships', () => {
    const t = tree(img('https://example.com/a.jpg'), img('/3d/container-20ft-exploded.jpg'));
    run(t, ['../../assets/photos/blog/a.jpg']);
    for (const child of t.children![0].children!) {
      expect(child.properties!.widths).toBeUndefined();
      expect(child.properties!.sizes).toBeUndefined();
    }
  });

  it('keeps an explicit width or sizes an author set', () => {
    const t = tree(img('a.jpg', { width: 600, sizes: '300px' }));
    run(t, ['a.jpg']);
    const p = t.children![0].children![0].properties!;
    expect(p.width).toBe(600);
    expect(p.sizes).toBe('300px');
  });
});
