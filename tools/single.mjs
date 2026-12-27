// One self-contained page: model, font, styles and code inside.
import fs from 'fs';
import { build } from 'vite';
const direct = { name: 'direct', transformIndexHtml: { order: 'pre', handler: (h) => h.replace('/src/main.js', '/src/app.js') } };
await build({ configFile: false, plugins: [direct], base: './', publicDir: false, logLevel: 'warn', build: { target: 'es2022', outDir: 'single', assetsInlineLimit: 1e9, cssCodeSplit: false, chunkSizeWarningLimit: 1e6, rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'app.js', assetFileNames: 'app[extname]' } } } });
const read = (f) => fs.readFileSync(`single/${f}`, 'utf8');
const html = read('index.html');
const js = read('app.js').replace(/<\/script/g, '<\\/script');
const css = read('app.css');
const title = html.match(/<title>[\s\S]*?<\/title>/)[0];
const main = html.match(/<main>[\s\S]*<\/main>/)[0];
fs.writeFileSync('../g1-joints.html', `${title}\n<style>${css}</style>\n${main}\n<script>addEventListener('error', () => { if (!document.documentElement.dataset.ready) document.documentElement.dataset.ready = 'failed'; });</script>\n<script type="module">${js}</script>\n`);
console.log((fs.statSync('../g1-joints.html').size / 1e6).toFixed(2), 'MB');
