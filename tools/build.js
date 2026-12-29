// Builds the site into dist/: the page's code and the worker's, each bundled
// and named by a hash of what's in it, with relative links so it works under
// any path. Usage: node tools/build.js [--out <dir>]
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..'), at = process.argv.indexOf('--out'), out = at > 0 ? resolve(process.argv[at + 1]) : join(root, 'dist');
// Only ever clears a folder this script made.
if (existsSync(out) && !existsSync(join(out, '.tilefirst-build'))) throw new Error(`${out} exists and isn't a build. Choose another folder.`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '.tilefirst-build'), '');

const bundle = async file => (await build({ entryPoints: [join(root, file)], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'none' })).outputFiles[0].text;
const save = (name, ext, text) => { const file = `${name}.${createHash('sha256').update(text).digest('hex').slice(0, 10)}.${ext}`; writeFileSync(join(out, file), text); return file; };
const swap = (text, from, to) => { if (text.split(from).length !== 2) throw new Error(`Expected exactly one ${from}`); return text.replace(from, () => to); };

const worker = save('worker', 'js', await bundle('src/worker.js'));
const app = save('app', 'js', swap(await bundle('src/app.js'), './worker.js', `./${worker}`));
const style = save('style', 'css', readFileSync(join(root, 'style.css'), 'utf8'));
let page = readFileSync(join(root, 'index.html'), 'utf8');
page = swap(page, 'href="style.css"', `href="${style}"`);
page = swap(page, 'src="src/app.js"', `src="${app}"`);
writeFileSync(join(out, 'index.html'), page);
for (const f of ['icon.svg', 'social.png', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));
console.log(`Built ${out}: ${app}, ${worker}, ${style}`);
