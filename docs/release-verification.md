# RenTrack release verification

For PR #11 the expected checked-in release label is rentrack-pr11-20261129. Bump RELEASE_ID in src/lib/releaseInfo.ts for each future release. This is a human-controlled release label, not a Git commit SHA. Vite produces a deterministic 16-hex fingerprint of selected frontend/backend source files and emits dist/release-build.json. The browser bundle contains the same build ID. Source assets, dependencies, environment variables, rules deployment and runtime configuration are not attested by this fingerprint. The server reports its own release label, the frontend manifest it serves in production, and Cloud Run's K_REVISION when supplied. A matching build is a useful consistency check, not a cryptographic attestation of the deployed backend.

## Before rollout
- Preserve accessible legacy photos; local files can be lost on instance replacement. Do not delete existing inventory records.
- Verify private bucket permissions and RENTRACK_MEDIA_BUCKET on the actual Cloud Run service. See private-media-deployment.md.
- Sync the merged GitHub main into AI Studio. Confirm src/lib/releaseInfo.ts and server/buildFingerprint.ts are present and the release label is current. Publish from the synchronized source, rather than redeploying an old container image.
- Preserve existing configuration and recheck it after publishing.

## After rollout
1. Open /api/health in a fresh browser tab. Confirm releaseId equals rentrack-pr11-20261129, frontendBuildId is a 16-character hex string (production build), durableMediaConfigured is true and the runtimeRevision agrees with the active Cloud Run revision if available.
2. In the signed-in application, scroll to Deployment information. Confirm the browser and served frontend build IDs match. If not, reload in a fresh browser session and verify the active revision/traffic and publication source. A service worker may still serve an older bundle; do not clear user data as a first troubleshooting step.
3. Upload a new synthetic found item and confirm an object appears in the private bucket. Verify the photo after redeployment and from another authorized session. The storage flag only checks configuration presence; it does not prove IAM or persistence.
4. Check Review Claim and potential matches, manually link a test claim, and verify a test release with a signature. Separately verify the deployed named Firestore database rules and all employee roles.
5. If any gate fails, stop further feature releases until diagnosed. Do not use live guest data for testing.

No new environment variables are required by this PR. No database rules or credentials are changed.
