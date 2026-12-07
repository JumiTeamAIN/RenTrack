# RenTrack commercial acceptance

Run the local fixture suite from the repository root with Node 24.

```sh
node --test tests/commercial-acceptance.test.mjs
```

The fixtures use in-memory Firestore documents and mock Stripe responses. Record deployment, browser, signed webhook and real transaction evidence separately with the tested revision, build and commit.

## Card-free pilot

- Verify the candidate revision, named Firestore database, least-privilege runtime identity, and token revocation checks. Capture the prior revision and verify the rollback path on an isolated revision.
- Use an approved pilot property and verified owner. Confirm the pilot flag and metering flag must both be enabled, with explicit property allowlisting. Confirm demo, unrelated owner and non-allowlisted property cannot initialize a pilot ledger.
- Set up Essential without a card. Verify the configured allowance, repeat setup, reload, reset date, and no cross-property balance visibility.
- Exercise successful, failed and concurrent AI scans. Verify one deduction per successful reserved operation, release after failure, and no negative balances. Verify rejection at zero credits while manual package and lost-item entry, photo attachments, and search remain available. Verify monthly rollover and purchased/complimentary carryover.
- Before pilot admission, verify applicable credential remediation and obtain approval for the single production pilot property.

## Stripe sandbox

- Use the isolated Platform Owner demo, configured test key, test customer and signed webhook. Confirm the success and cancel returns load the demo billing view and do not grant access by themselves.
- Verify a paid pack adds exactly 100 sandbox credits. Replay the webhook and verify the original purchase remains the only grant. Verify unpaid, refunded, disputed and mismatched transactions add no credits.
- Verify Professional activation after a paid invoice, a paid renewal granting the next period once, cancellation and expiry, and failed-payment behavior. Check test status against Stripe and confirm live balances stay untouched.
- Exercise interrupted checkout, duplicate delivery, subscription lock recovery and rollback. Review unresolved lifecycle and reservation reconciliation before approving any live payment adapter.

## Rollback

Disable the pilot access flag and remove the pilot property from the metering allowlist using the approved configuration, restoring the prior behavior. Restore the prior verified revision if necessary. Preserve ledger, audit and sandbox reconciliation records. Recheck manual entry, attachments and the release marker from a clean browser after rollback.

Commercial activation remains blocked pending independent deployed evidence, verified live entitlements and a separately approved rollout.
