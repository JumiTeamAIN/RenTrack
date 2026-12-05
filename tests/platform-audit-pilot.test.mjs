import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
const audit=server.slice(server.indexOf("app.get('/api/platform/audit'"),server.indexOf('// Manual pilot grants'));
const pilot=server.slice(server.indexOf("app.post('/api/platform/pilot-access'"),server.indexOf('// Explicit owner-only binding'));
test('audit directory has pinned owner and revocation check with no writes',()=>{assert.match(audit,/actor.uid!==uid/);assert.match(audit,/verifyIdToken\(req.authToken!,true\)/);assert.match(audit,/limit\(26\)/);assert.doesNotMatch(audit,/\.(?:set|update|delete|create)\(/);});
test('pilot controls require activation, MFA, confirmation and bounded duration',()=>{assert.match(pilot,/RENTRACK_PLATFORM_PILOT_ENABLED/);assert.match(pilot,/sign_in_second_factor/);assert.match(pilot,/confirmation!==hotelId/);assert.match(pilot,/days>90/);assert.match(pilot,/authorizationReference/);});
test('pilot changes cannot replace non-pilot grants and are audited atomically',()=>{assert.match(pilot,/old.source!=='manual_pilot'/);assert.match(pilot,/db.runTransaction/);assert.match(pilot,/tx.set\(grant/);assert.match(pilot,/tx.create\(audit/);assert.doesNotMatch(pilot,/tx.delete\(/);});
