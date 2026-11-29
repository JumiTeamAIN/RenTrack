# AI reliability and model fallback

RenTrack uses the hotel's selected primary model for package label extraction, found-item photo analysis and natural-language inventory search. The server may make at most one additional application-controlled attempt after an eligible failure.

- Default backup: Gemini 3.1 Flash Lite when a different primary is selected; Gemini 4 Hydrogen when Flash Lite is primary. These are existing RenTrack model IDs, not independently confirmed availability for a particular API key. Optional server runtime setting RENTRACK_AI_FALLBACK_MODEL may specify an existing allowed model or off. Invalid or identical fallback disables model switching.
- On model unavailable (404), explicit transient provider errors (500/502/503/504), or a rejected/invalid response, one fallback may run. For found-item schema/response errors, prioritize the existing basic catalog compatibility path on the primary model rather than switching models. No third attempt.
- On quota/rate limit, access rejection, timeout or unknown failures, stop automatically and present a specific error. Staff may retry explicitly or enter details manually.
- Image attempts have a 45s per-attempt deadline, search 25s, and each request has a shared 60s maximum application-side deadline. AbortSignal cancels the client wait; provider processing and billing may continue. SDK HTTP retry attempts are set to one per request.
- Safe structured Cloud Run logs include endpoint, selected model, attempt number, outcome and elapsed milliseconds. No image, raw response, prompt, guest data, token or API key is logged by this policy. The existing UI reports the actual model used. These are operational logs, not durable usage accounting.
- Existing client-side property quota is unchanged. It does not count failed or backup attempts reliably. Server-side property authorization, atomic usage metering, quota enforcement and spend estimates need a follow-up before commercial use. No changes to authentication, storage, Firestore rules or provider credentials.

## Production acceptance
After the deployment identity is verified, use synthetic package and item images, run successful scans on each configured primary, test a model unavailable/temporary failure in a controlled test environment, confirm manual intake on outage simulation, and inspect logs for correct attempt counts. Do not intentionally exhaust live quotas. Verify the property settings and credentials remain intact. Tests use simulated provider errors, not paid Gemini requests.
