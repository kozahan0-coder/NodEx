# Cloudflare migration — stage 1

Target: Cloudflare Workers + SQLite Durable Objects for application state, Realtime SFU and TURN for media, signed Electron installers for endpoints. Retain portable self-hosted implementation as a fallback, not a silent fallback.

This is a private local-test prototype, not a production deployment. No public routes, workers.dev or preview URLs are enabled. The staging endpoint requires an independent secret and an enrollment code. Existing live databases and user profiles cannot be imported. The original signed command validation, replay protection, membership/roles, opaque metadata and fresh-pilot GroupInfo consensus are reused, with SQLite adapted to Durable Object transactions. Media authorization explicitly fails; existing Electron clients will not connect to this prototype because required media capabilities are absent. The prototype does not yet implement WebSocket hibernation, public abuse prevention, production backups or federation.

Realtime internal adapter implements the published fixed-host API routes, validates local relay candidates, bounds responses, generates short-lived TURN credentials and strips STUN. It is not routed through the Worker. Membership/epoch/session ownership, negotiation serialization, revocation and cleanup, real peer relay inspection, provider-level cost controls and MLS-derived encrypted encoded transforms must pass before enabling it. Never expose provider keys to clients. Never treat DTLS-SRTP to the SFU as E2EE. The existing LiveKit E2EE implementation cannot be assumed compatible with raw SFU. No live Cloudflare requests are made by adapter unit tests.

Cloudflare Realtime shares 1,000 GB/month egress allowance between SFU and TURN; excess is billed. Workers Free has distinct request, CPU and SQLite usage limits. Do not enable paid resources, automatic upgrade or publicly accessible SFU API until usage accounting, revocation, limits and operator approval are verified. No absolute anonymity: Cloudflare can observe connection metadata and IP addresses. One Cloudflare account is a single provider dependency, not federation.

Validation: GitHub Actions dry-run bundling and local workerd/SQLite testing; mock Realtime API tests. Real Cloudflare deployment, real Realtime traffic, actual device capture and high-resolution performance tests remain open. No credentials are required in GitHub for local tests.

Official references:
- https://developers.cloudflare.com/realtime/sfu/api/
- https://developers.cloudflare.com/realtime/sfu/get-started/connection-patterns/
- https://developers.cloudflare.com/realtime/turn/generate-credentials/
- https://developers.cloudflare.com/realtime/sfu/platform/pricing/
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
