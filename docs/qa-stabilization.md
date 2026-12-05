# RenTrack QA stabilization

Source: QA audit December 5, 2026, 30 passed, 8 failed, 28 blocked; 7 distinct defects. No production data changes authorized by this PR.

| ID | Action | Acceptance |
|---|---|---|
| RT-BUG-001 | Seed only valid open claims; remove unsigned collected sample transition | Launch isolated demo, reload, verify inventory and membership; reset only demo |
| RT-BUG-002 | Hide pending package writes and normalize actor fields | Manual and sample-photo intake persist after reload with one audit record each; rejected writes never appear as saved |
| RT-BUG-003 | Existing narrow transfer validator in main; verify deployed rules | Location-only and location/status transfer persist with audit |
| RT-BUG-004 | Transactional reciprocal linking; ownership confirmation | Both sides persist; competing links, cross-property and one-sided writes denied |
| RT-BUG-005 | Existing disposition rules in main; verify deployed rules | Donation on fresh ordinary item persists with audit; sensitive permissions preserved |
| RT-BUG-006 | Closure already in main; verify deployed frontend and rules | Close unmatched claim with reason; history survives reload |
| RT-BUG-007 | Clear stale errors on switching and submission | Rejected donation followed by successful signed release shows no prior error |

## Release gate
- Compare deployed Firestore rules with reviewed repository revision in the actual Firebase project/database; do not infer rules version from frontend fingerprint. Back up deployed rules and confirm project identity before publishing. Deploy matching app and rules with authorized operator. Never use production hotel data for destructive testing.
- Run both existing CI workflows; add expanded emulator coverage for claim linking and demo seed compatibility. Independently retest all seven defects and 28 blocked cases on isolated property, including actual employee roles; simulated demo role is not an authentication boundary.
- No defect is closed until independent retest succeeds. Do not release commercially with unresolved critical/high defects.
