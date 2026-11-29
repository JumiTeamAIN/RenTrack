# RenTrack private media deployment

## Before merging and deploying

- This PR changes the private package and lost-and-found photo upload/retrieval endpoints. New uploads require an explicitly configured private Google Cloud Storage bucket. Missing configuration returns 503 rather than writing to ephemeral disk. Manual records without photos remain possible.
- Existing Firestore media references (mediaId, accessToken) do not change. Old local images are read only if still present on the current instance; a rollout cannot recover images already lost with an instance. Preserve/export any accessible legacy images **before** replacing the running service. Do not delete original records.
- Create a dedicated RenTrack bucket in the Cloud project selected for the actual Cloud Run deployment. Use a globally unique name, preferably in the same region as the service. Enable uniform bucket-level access and enforce public access prevention. No allUsers or allAuthenticatedUsers grants.
- Identify the actual Cloud Run service runtime identity (not the deployer). At the bucket level grant Storage Object Creator and Storage Object Viewer, or a narrower custom role with storage.objects.create/get. Do not grant Storage Admin or create/download a service account key. The Firebase Admin SDK uses application default credentials on Cloud Run.
- Set the Cloud Run runtime environment variable RENTRACK_MEDIA_BUCKET to the exact bucket name, without gs:// or a path. This is configuration, not a secret. Configure it for every active deployment serving RenTrack before rolling out the new version. Do not overwrite other environment variables.
- No Firestore rules changes or browser Storage SDK access are required. The API verifies a Firebase ID token and the current membership document in RenTrack's named Firestore database before upload/read. Access also requires the existing media token on retrieval. Cloud objects use the rentrack/v1/hotels/{hotelId}/{mediaId} prefix; only a SHA-256 token hash is saved in object metadata.

## Acceptance gate (use synthetic data)

1. Upload and save a sample package photo and a sample lost-and-found photo with each of the three active employee roles.
2. Verify the corresponding private objects exist in the configured bucket and the photos display from another authorized session.
3. Deploy a fresh revision or use another instance; confirm both photos still display.
4. Confirm an unverified, deactivated or other-property account cannot upload or read a photo, even with its media token. Confirm an anonymous request and an incorrect token fail.
5. Verify an unconfigured or inaccessible bucket produces a visible error and does not silently create a local photo. Check manual intake without photos.
6. Confirm public anonymous object URL access fails. Check the actual service account and bucket IAM grants.

## Retention and migration

Do not enable automatic age-based deletion on this bucket yet. Hotels may have differing retention policies and legal holds; implement audited record-aware deletion and orphan cleanup separately after retention rules are approved. The current PR intentionally has no deletion endpoint or automatic migration. Previously saved local files can be missing after deployment or instance shutdown; a controlled migration of recoverable data requires access to the source instance and should preserve the same object key and token hash. Mock tests are not evidence of a successful production GCS deployment.

Official documentation:
- https://firebase.google.com/docs/storage/admin/start
- https://cloud.google.com/storage/docs/public-access-prevention
- https://cloud.google.com/storage/docs/request-preconditions
