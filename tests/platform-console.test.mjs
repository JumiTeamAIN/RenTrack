import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
const route=server.slice(server.indexOf("app.get('/api/platform/properties'"),server.indexOf('// Recovery is disabled until strong authentication'));
test('directory requires verified authentication and configured UID',()=>{assert.match(route,/requireFirebaseAuth/);assert.match(route,/user.uid!==ownerUid/);assert.match(route,/verifyIdToken\(req.authToken!,true\)/);assert.match(route,/email_verified/);assert.match(route,/jumi@teamain\.org/);});
test('directory restricts database and paginates',()=>{assert.match(route,/firestoreDatabaseId==='\(default\)'/);assert.match(route,/limit\(26\)/);assert.match(route,/slice\(0,25\)/);assert.match(route,/Cache-Control','no-store'/);});
test('directory has no operational record reads or mutations',()=>{assert.doesNotMatch(route,/collection\(['"](?:packages|lost_found|guest_claims|audit_logs)['"]\)/);assert.doesNotMatch(route,/\.(?:set|update|delete|create)\(/);});
