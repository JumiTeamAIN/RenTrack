# RenTrack Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Hotel-Level Isolation**: No authenticated user may read, list, create, update, or delete any document under `/hotels/{hotelId}` unless an active employee record exists at `/hotels/{hotelId}/employees/{request.auth.uid}` with `status == 'active'`.
2. **Email Verification Gate**: All authenticated data writes and hotel reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Privilege Escalation**: An employee cannot create or modify their own `role` or `status` in `/hotels/{hotelId}/employees/{uid}` unless they are already an active `hotel_admin` for that hotel, OR they are bootstrapping a brand-new hotel where `ownerUid == request.auth.uid`, OR they are accepting a matching verified-email pending invite at `/hotels/{hotelId}/invites/{inviteId}`.
4. **Terminal State Locking**:
   - Packages in terminal states (`Collected`, `Returned to Sender`) cannot be modified by Associates; only `hotel_admin` or `manager` can perform documented corrections.
   - Lost & Found items in terminal disposition states (`Claimed`, `Shipped`, `Donated`, `Disposed`) cannot be modified by Associates; only `hotel_admin` or `manager` can perform corrections.
5. **Disposition Approval RBAC**: Associates cannot approve disposal/donation (`Pending Disposal` -> `Donated` / `Disposed`). Only `hotel_admin` or `manager` may set `dispositionApprovedByUid` or transition items to `Donated`/`Disposed`.
6. **Immutable Audit Trail**: Documents in `/hotels/{hotelId}/audit_logs/{logId}` are strictly append-only (`create` allowed for active hotel employees with `actorUid == request.auth.uid`, `update` and `delete` forbidden except demo reset by hotel owner on `isDemo == true` properties).
7. **Temporal Integrity**: `createdAt` and `updatedAt` timestamps on creates and updates must equal `request.time`. `createdAt` and creator/owner UIDs are immutable after creation.
8. **Path & Size Hardening**: All path IDs match `^[a-zA-Z0-9_\\-]+$` and are `<= 128` chars. All strings and arrays have strict upper size bounds.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return `PERMISSION_DENIED`)

1. **Cross-Property Package Read**: Employee of `hotel_A` tries `get(/hotels/hotel_B/packages/pkg_1)`.
2. **Cross-Property List Query**: Employee of `hotel_A` tries `list(/hotels/hotel_B/lost_found)`.
3. **Self-Promotion to Hotel Admin**: An `associate` tries `update(/hotels/hotel_A/employees/{ownUid}, { role: 'hotel_admin' })`.
4. **Shadow Ghost Field Injection**: An `associate` tries `create(/hotels/hotel_A/packages/pkg_2, { ...validFields, isAdminOverride: true })`.
5. **Unverified Email Spoof**: A user with `email_verified: false` tries to create a hotel or read an invite.
6. **Identity Spoofing on Package Intake**: An `associate` tries `create(/hotels/hotel_A/packages/pkg_3, { ...validFields, receivedByUid: 'other_uid' })`.
7. **Associate Approving Disposal**: An `associate` tries `update(/hotels/hotel_A/lost_found/item_1, { status: 'Disposed', dispositionApprovedByUid: ownUid })`.
8. **Terminal Package Mutation by Associate**: An `associate` tries to modify a `Collected` package back to `Received`.
9. **Audit Log Tampering**: Even a `hotel_admin` tries `update(/hotels/hotel_A/audit_logs/log_1, { summary: 'tampered' })` or `delete`.
10. **Client Timestamp Backdating**: Employee tries `create(/hotels/hotel_A/packages/pkg_4, { ...validFields, createdAt: Timestamp(2020-01-01) })`.
11. **Oversized ID Poisoning**: Attacker tries `create(/hotels/hotel_A/packages/<200-char-invalid-id>, ...)`.
12. **Deactivated Employee Access**: An employee with `status: 'deactivated'` tries to read or write packages in `hotel_A`.
