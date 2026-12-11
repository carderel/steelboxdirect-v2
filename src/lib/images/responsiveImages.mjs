/**
 * RESPONSIVE IMAGES (audit item 14b, 2026-12-09).
 *
 * Before this module, Markdown body images shipped at their full source width (2816 px) with no
 * srcset, and the page templates shipped one fixed 1600 to 1800 px file to every screen. A phone
 * downloaded the desktop file. The worst page carried 1.7 MB of images.
 *
 * The rule now: every content image ships a srcset of RESPONSIVE_STEPS, capped at RESPONSIVE_MAX,
 * plus a `sizes` that says how wide it actually renders. The browser then picks about 800 px on a
 * phone and at most 1400 px on a desktop. Nothing here changes how an image LOADS: there is no
 * loading="lazy" anywhere (owner rule, no-lazy-load-minimal-js), and rehypeEagerImages still sets
 * loading="eager" on every Markdown image.
 *
 * Plain .mjs on purpose: astro.config.mjs imports the rehype plugin below, and the page templates
 * import responsiveImage() from the same file, so there is one list of widths, not two.
 */

/** Largest width any content image is offered at. */
export const RESPONSIVE_MAX = 1400;

/** srcset candidates. 800 is the phone target (390 css px at 2x), 1400 the desktop ceiling. */
export const RESPONSIVE_STEPS = [480, 800, 1200, 1400];

/**
 * The srcset widths for an image whose largest useful size is `max` px.
 * Never above RESPONSIVE_MAX, always ends on the cap itself so the top candidate is exact.
 * @param {number} max
 * @returns {number[]}
 */
export function responsiveWidths(max = RESPONSIVE_MAX) {
  const cap = Math.min(Math.max(1, Math.round(max)), RESPONSIVE_MAX);
  const steps = RESPONSIVE_STEPS.filter((w) => w < cap);
  return [...steps, cap];
}

/**
 * Props to spread onto an astro:assets <Image>: the fallback width, the srcset widths and sizes.
 * `max` is the width the template used to hard code (1000, 1600, 1800...). `sizes` defaults to
 * full width on a phone or tablet and the capped width on a desktop, which never under-asks.
 * @param {number} max
 * @param {string} [sizes]
 * @returns {{ width: number, widths: number[], sizes: string }}
 */
export function responsiveImage(max, sizes) {
  const widths = responsiveWidths(max);
  const cap = widths[widths.length - 1];
  return {
    width: cap,
    widths,
    sizes: sizes ?? `(max-width: 960px) 100vw, ${cap}px`,
  };
}

/**
 * The rendered width of a Markdown body image: .post-body in src/pages/blog/[...slug].astro is
 * 760 px including 32 px of padding a side (20 px a side under 960 px).
 */
export const POST_BODY_SIZES = '(max-width: 760px) calc(100vw - 40px), 696px';

/**
 * Rehype plugin: gives every Markdown <img> srcset widths and sizes. It must run BEFORE Astro's own
 * rehypeImages step, which copies the node's properties into the getImage() options; user rehype
 * plugins do run first. getImage() turns `widths` into the srcset and passes `sizes` through.
 * A width already on the node is left alone; otherwise the fallback src is the capped width.
 *
 * Only images Astro will optimize are touched (the same imagePaths test rehypeImages uses). A
 * remote or /public image stays a plain <img>, and `widths` on it would be an invalid attribute.
 */
export function rehypeResponsiveImages() {
  const walk = (node, optimized) => {
    if (node.type === 'element' && node.tagName === 'img' && optimized(node)) {
      const props = node.properties ?? {};
      node.properties = {
        ...props,
        width: props.width ?? RESPONSIVE_MAX,
        widths: props.widths ?? responsiveWidths(RESPONSIVE_MAX),
        sizes: props.sizes ?? POST_BODY_SIZES,
      };
    }
    for (const child of node.children ?? []) walk(child, optimized);
  };
  return (tree, file) => {
    const paths = file?.data?.imagePaths;
    const optimized = (node) => {
      const src = node.properties?.src;
      if (typeof src !== 'string' || !paths || typeof paths.has !== 'function') return false;
      try {
        return paths.has(decodeURI(src));
      } catch {
        return paths.has(src);
      }
    };
    walk(tree, optimized);
  };
}
