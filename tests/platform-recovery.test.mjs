import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
const route=server.slice(server.indexOf("app.post('/api/platform/recover-property'"),server.indexOf('// Platform audit metadata only'));
test('recovery requires explicit activation, pinned owner and recent MFA',()=>{assert.match(route,/RENTRACK_PLATFORM_RECOVERY_ENABLED/);assert.match(route,/actor.uid!==ownerUid/);assert.match(route,/verifyIdToken\(req.authToken!,true\)/);assert.match(route,/sign_in_second_factor/);assert.match(route,/verified.auth_time>300/);});
test('recovery requires verified target and property confirmation',()=>{assert.match(route,/confirmation!==hotelId/);assert.match(route,/target.disabled\|\|!target.emailVerified/);assert.match(route,/expectedOwnerEmail/);assert.match(route,/authorizationReference/);assert.match(route,/h.isDemo!==false/);});
test('recovery changes ownership and membership in audited transaction without deleting hotel records',()=>{assert.match(route,/db.runTransaction/);assert.match(route,/tx.set\(targetMembership/);assert.match(route,/tx.update\(hotelRef,\{ownerUid:target.uid/);assert.match(route,/tx.create\(auditRef/);assert.doesNotMatch(route,/tx.delete\(/);assert.doesNotMatch(route,/collection\(['"](?:packages|lost_found|guest_claims)['"]\)/);});
