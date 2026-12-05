import test from 'node:test';
import assert from 'node:assert/strict';
import {isMissingAssetOrApi} from '../server/staticFallback.ts';
test('missing scripts, styles and API routes are not SPA navigations',()=>{
 for(const p of ['/assets/index-old.js','/registerSW.js','/workbox-deadbeef.js','/src/assets/photo.jpg','/assets/missing','/api/platform/missing','/api','/manifest.webmanifest','/release-build.json','/foo.css/'])assert.equal(isMissingAssetOrApi(p),true,p);
 for(const p of ['/','/settings','/packages','/lost-found','/apiary'])assert.equal(isMissingAssetOrApi(p),false,p);
});
