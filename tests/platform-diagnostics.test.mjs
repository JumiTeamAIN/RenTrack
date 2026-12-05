import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
const logger=source.slice(source.indexOf('function platformDiagnostic('),source.indexOf('// Platform support directory:'));
test('platform diagnostics log allowlisted codes, not raw exceptions or credentials',()=>{assert.match(logger,/allowed.includes\(code\)/);assert.match(logger,/RENTRACK_PLATFORM_DIAGNOSTIC/);assert.doesNotMatch(logger,/error\.message|error\.stack|authToken|JSON.stringify\(error\)/);});
test('directory reports each dependency failure while retaining revocation checks',()=>{const route=source.slice(source.indexOf("app.get('/api/platform/properties'"),source.indexOf('// Recovery is disabled'));for(const stage of ['configuration','token_revocation_check','trusted_owner_read','database_initialization','property_query','property_metadata_reads'])assert.ok(route.includes(stage));assert.match(route,/verifyIdToken\(req.authToken!,true\)/);assert.match(route,/hasTrustedPlatformOwner/);assert.match(route,/platformDiagnostic\('directory',stage,error\)/);});
