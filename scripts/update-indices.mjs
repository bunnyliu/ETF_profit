import {readFile, writeFile, rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {INDICES, normalizeIndex, validateIndices} from '../docs/indices.mjs';
const run = promisify(execFile);
const target = fileURLToPath(new URL('../docs/indices.json', import.meta.url));
let previous = {version:1, items:[]};
try { previous = validateIndices(JSON.parse(await readFile(target, 'utf8'))); }
catch (_) { /* No usable seed. Successful public responses can create one. */ }
const collectedAt = new Date().toISOString();
const results = await Promise.all(INDICES.map(async index => {
  try {
    // No browser cookies, private portfolio data, API keys or cross-origin proxy.
    const {stdout} = await run('curl', ['--fail', '--silent', '--show-error', '--max-time', '20', index.url], {timeout:25000, maxBuffer:1024*1024});
    return {id:index.id, item:normalizeIndex(index.id, JSON.parse(stdout), collectedAt)};
  } catch (_) { return {id:index.id, item:null}; }
}));
const items = results.map(result => result.item || previous.items.find(item => item.id === result.id)).filter(Boolean);
const failed = results.filter(result => !result.item).map(result => result.id);
if (!items.length) throw Error('No public index response or usable previous snapshot; refusing to publish empty data.');
const snapshot = validateIndices({version:1, collected_at:collectedAt, failed, items});
await writeFile(target + '.tmp', JSON.stringify(snapshot, null, 2) + '\n');
await rename(target + '.tmp', target);
console.log(`Public indices collected: ${results.filter(result => result.item).map(result => result.id).join(', ') || 'none'}`);
if (failed.length) console.warn(`Retained previous values where available: ${failed.join(', ')}`);
