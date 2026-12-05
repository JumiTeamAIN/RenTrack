import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('generated worker does not precache navigation shell or activate automatically',()=>{
 const c=read('vite.config.ts');
 assert.match(c,/registerType: 'prompt'/);
 assert.match(c,/injectRegister: null/);
 assert.match(c,/navigateFallback: null/);
 assert.match(c,/skipWaiting: false/);
 assert.match(c,/clientsClaim: false/);
 assert.doesNotMatch(c,/globPatterns:.*html/);
});
test('built service worker excludes HTML shell and API routes from precache',()=>{
 const sw=read('dist/sw.js');
 assert.doesNotMatch(sw,/url:["'](?:\/)?index\.html["']/);
 assert.doesNotMatch(sw,/url:["'](?:\/)?api\//);
 assert.match(sw,/SKIP_WAITING/);
});
test('refresh requires explicit confirmation, no background reload',()=>{
 const c=read('src/components/ReleaseUpdateBanner.tsx');
 assert.match(c,/window\.confirm\(/);
 assert.equal((c.match(/window\.location\.reload\(/g)||[]).length,1);
 assert.match(c,/updateViaCache:'none'/);
 assert.match(c,/cache:'no-store'/);
 assert.match(c,/visibilitychange/);
});
test('HTML and service worker bypass HTTP cache',()=>{
 const c=read('server.ts');
 assert.match(c,/filePath\.endsWith\('sw\.js'\).*no-store/);
 assert.match(c,/no-store, max-age=0'\);\s*res\.sendFile/);
});
