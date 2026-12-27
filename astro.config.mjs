// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import csp from './src/lib/csp-integration.mjs';
import rehypeProse from './src/lib/rehype-prose.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://davidmgray.com',
  trailingSlash: 'ignore',
  // Demos that used to have a page on /play. They live in their write-ups now.
  redirects: {
    '/play/draw-a-digit': '/work/knn-digits',
    '/play/is-it-poisonous': '/work/id3-mushrooms',
    '/play/route-the-robots': '/work/lacam-mapf',
    // Races that became games of their own.
    '/play/minesweeper-race': '/play/minesweeper',
    '/play/race-2048': '/play/2048',
  },
  integrations: [
    mdx(),
    sitemap({ filter: (page) => !page.includes('/design-system') }),
    // Must run last: it hashes the final HTML. Wordlet is Flutter's own build.
    csp({ skip: ['wordlet'] }),
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Lightning CSS minifies for these. Without a Safari target it folds
      // `animation-timeline` into the `animation` shorthand, which Safari
      // rejects, so every scroll-driven animation silently stops there.
      cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'],
    },
  },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex, rehypeProse],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-dimmed' },
      wrap: true,
    },
  },
});

