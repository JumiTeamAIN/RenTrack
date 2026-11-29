import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Security Rules & Blueprint Invariant Verification Suite
 * Validates that /firestore.rules enforces all 12 "Dirty Dozen" invariants from security_spec.md
 * and remains synchronized with /firebase-blueprint.json.
 */
function runSecurityRulesVerification(): void {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

  const rules = fs.readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
    entities: Record<string, { properties: Record<string, unknown> }>;
  };

  // 1 & 2. Global Default Deny + Active Employee Hotel-Level Isolation
  assert.match(rules, /match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);
  assert.match(rules, /function isActiveEmployee\(hotelId\)[\s\S]*?status == 'active'/);
  assert.match(rules, /match \/packages\/\{packageId\}[\s\S]*?allow get: if isValidId\(hotelId\) && isValidId\(packageId\) && isActiveEmployee\(hotelId\);/);
  assert.match(rules, /match \/lost_found\/\{itemId\}[\s\S]*?allow list: if isEmailVerified\(\)[\s\S]*?resource\.data\.hotelId == hotelId;/);

  // 3. No Self-Assigned Privilege Escalation
  assert.match(rules, /match \/employees\/\{employeeUid\}[\s\S]*?isHotelAdmin\(hotelId\)[\s\S]*?affectedKeys\(\)\.hasOnly\(\['displayName', 'role', 'department', 'status', 'updatedAt'\]\)/);
  assert.match(rules, /employeeUid == request\.auth\.uid[\s\S]*?affectedKeys\(\)\.hasOnly\(\['displayName', 'updatedAt'\]\)/);

  // 4. Schema Strictness (hasAll + hasOnly preventing ghost field injection)
  assert.match(rules, /function isValidPackage\(data, hotelId, packageId\)[\s\S]*?data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /function isValidPackage\(data, hotelId, packageId\)[\s\S]*?data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /function isValidLostFound\(data, hotelId, itemId\)[\s\S]*?data\.keys\(\)\.hasOnly\(/);

  // 5. Email Verification Gate
  assert.match(rules, /function isEmailVerified\(\)[\s\S]*?request\.auth\.token\.email_verified == true/);

  // 6. Identity Binding on Intake
  assert.match(rules, /incoming\(\)\.receivedByUid == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.loggedByUid == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.actorUid == request\.auth\.uid/);

  // 7. Associate Blocked from Approving Disposal / Donation
  assert.match(rules, /!\(incoming\(\)\.status in \['Donated', 'Disposed'\]\)/);
  assert.match(rules, /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\[\s*'dispositionApprovedByUid'/);

  // 8. Terminal State Locking for Associates
  assert.match(rules, /!\(existing\(\)\.status in \['Collected', 'Returned to Sender'\]\)/);
  assert.match(rules, /!\(existing\(\)\.status in \['Claimed', 'Shipped', 'Donated', 'Disposed'\]\)/);

  // 9. Audit Log Immutability
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*?allow update: if false;/);
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*?allow delete: if isValidId\(hotelId\) && isValidId\(logId\) && isDemoOwner\(hotelId\);/);

  // 10. Temporal Integrity
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 11. Path & Size Hardening
  assert.match(rules, /function isValidId\(id\)[\s\S]*?id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 12. Deactivated Employee Exclusion
  assert.match(rules, /get\(employeePath\(hotelId, request\.auth\.uid\)\)\.data\.status == 'active'/);

  // Blueprint Entity Sync Check
  for (const entity of [
    'UserProfile',
    'UserMembership',
    'HotelProperty',
    'EmployeeRecord',
    'EmployeeInvite',
    'StorageLocation',
    'PackageRecord',
    'LostFoundItem',
    'GuestClaimReport',
    'AuditLogEntry',
  ]) {
    assert.ok(blueprint.entities[entity], `Missing blueprint entity: ${entity}`);
  }

  console.log('PASS: All 12 security invariants and blueprint entities verified against firestore.rules.');
}

runSecurityRulesVerification();
