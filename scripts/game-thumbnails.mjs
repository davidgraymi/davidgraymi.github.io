#!/usr/bin/env node
// Captures the card previews on /play: one dark and one light screenshot of
// each game mid-play, written to src/assets/games/<slug>-<theme>.webp.
//
//   npm run build && npm run games:thumbnails
//   npm run games:thumbnails -- pong reversi    # just these
//
// Each game is played to a good moment by its scene in ./game-scenes.mjs.
// Serves dist/ itself and drives your local Chrome (set
// CHROME_PATH to use another Chromium). Re-run it when a game's look changes.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { kit, scenes, spy } from './game-scenes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'src/assets/games');
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/opt/pw-browsers/chromium');

// A minimal static server for dist/ (enough for the player pages).
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.bin': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  let file = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(dist)) return res.writeHead(403).end();
  if (!path.extname(file)) file = path.join(file, 'index.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

const html = await (await fetch(`${BASE}/play`)).text();
const slugs = [...new Set([...html.matchAll(/href="\/play\/([a-z0-9-]+)"/g)].map((m) => m[1]))];
const asked = process.argv.slice(2);
const unknown = asked.filter((s) => !slugs.includes(s));
const missing = slugs.filter((s) => !scenes[s]);
if (unknown.length || missing.length) {
  if (unknown.length) console.error(`No such game: ${unknown.join(', ')}`);
  if (missing.length) console.error(`No scene in scripts/game-scenes.mjs for: ${missing.join(', ')}`);
  process.exit(1);
}
await mkdir(outDir, { recursive: true });

const SEED = 7;
const browser = await chromium.launch({ executablePath: CHROME });
const failed = [];
async function capture(slug) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 816 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  try {
    // Skip the first-visit "How to play" sheet.
    await ctx.addInitScript((s) => localStorage.setItem(`play-seen:/play/${s}`, '1'), slug);
    await ctx.addInitScript(spy, SEED);
    const page = await ctx.newPage();
    // A fixed date, since Wordlet's word depends on it.
    await page.clock.install({ time: new Date('2026-12-03T12:00:00') });
    await page.goto(`${BASE}/play/${slug}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200); // let lazy games mount and draw
    await page.clock.pauseAt(new Date('2026-12-03T12:05:00'));
    await scenes[slug](kit(page));
    // Both themes show the same moment.
    for (const theme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: theme });
      await new Promise((r) => setTimeout(r, 900)); // CSS transitions run on real time
      // With its clock stopped, Chrome can leave a canvas on the old theme's background.
      for (const v of ['hidden', '']) {
        await page.evaluate((v) => document.querySelectorAll('.play-stage canvas').forEach((c) => (c.style.visibility = v)), v);
        await new Promise((r) => setTimeout(r, 60));
      }
      // The stage below the player's bar is 1024x768: what a player sees, at 4:3.
      const shot = await page.locator('.play-stage').screenshot();
      const file = path.join(outDir, `${slug}-${theme}.webp`);
      await sharp(shot).resize({ width: 960, height: 720, fit: 'cover' }).webp({ quality: 78 }).toFile(file);
      console.log(path.relative(root, file));
    }
  } catch (err) {
    failed.push(slug);
    console.error(`${slug}: ${err.message}`);
  }
  await ctx.close();
}
// A few at a time: every game waits on its own clock, so they don't disturb each other.
const queue = asked.length ? [...asked] : [...slugs];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) await capture(queue.shift());
  }),
);
await browser.close();
server.close();
if (failed.length) {
  console.error(`\nKept the old previews for: ${failed.join(', ')}`);
  process.exit(1);
}
