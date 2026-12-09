/**
 * og:type and the RSS alternate link (audit items 13a and 13b, 2026-12-09).
 *
 * Blog posts declare og:type "article" through BaseLayout's ogType prop; every other page stays
 * "website". The blog post template keeps pageType "guide", because pageType also drives the floating
 * sidebar and the home class. Every page advertises /rss.xml in <head>.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const layout = read('src/layouts/BaseLayout.astro');
const post = read('src/pages/blog/[...slug].astro');

describe('og:type', () => {
  it('BaseLayout renders og:type from the ogType prop, defaulting to website', () => {
    expect(layout).toContain('<meta property="og:type" content={ogType} />');
    expect(layout).toMatch(/ogType = 'website',/);
  });
  it('blog posts pass article and keep pageType guide', () => {
    expect(post).toContain('ogType="article"');
    expect(post).toContain('pageType="guide"');
  });
});

describe('RSS discovery', () => {
  it('BaseLayout advertises /rss.xml in head', () => {
    const head = layout.slice(layout.indexOf('<head>'), layout.indexOf('</head>'));
    expect(head).toContain(
      '<link rel="alternate" type="application/rss+xml" title="Steel Box Direct Blog" href="https://steelboxdirect.com/rss.xml" />',
    );
  });
  it('the feed route exists', () => {
    expect(read('src/pages/rss.xml.ts')).toContain('export async function GET');
  });
});
