// Builds Sunup as one self-contained HTML page for publishing as a Claude artifact.
// Inside the Claude app it can ask Claude (photo meal estimates) on the viewer's own plan.
// Usage: node scripts/build-artifact.mjs  ->  dist-artifact/sunup.html
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

execSync('npx tsc --noEmit && npx vite build --mode artifact', { stdio: 'inherit' });
const dir = 'dist-artifact';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const assets = join(dir, 'assets');
const files = readdirSync(assets);
const js = files.filter((f) => f.endsWith('.js'));
const css = files.filter((f) => f.endsWith('.css'));
if (js.length !== 1) throw new Error(`expected one JS bundle, found ${js.join(', ')}`);
// Keep "</script" and "<!--" inside the bundle from closing or confusing the inline tag.
const script = readFileSync(join(assets, js[0]), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const style = css.map((f) => readFileSync(join(assets, f), 'utf8')).join('\n');
if (!html.includes('<div id="root"></div>')) throw new Error('index.html changed shape');

// The Artifact tool adds the doctype, head and body, so the page starts with its own title and style.
const page = [
  '<title>Sunup</title>',
  '<meta name="theme-color" content="#09100c">',
  `<style>${style}\nbody{background:#09100c}</style>`,
  '<div id="root"></div>',
  `<script type="module">${script}</script>`,
].join('\n');
writeFileSync(join(dir, 'sunup.html'), page);
console.log(`wrote ${join(dir, 'sunup.html')} (${Math.round(page.length / 1024)} KB)`);
