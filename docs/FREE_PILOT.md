# Zero-cost pilot deployment — operator handoff

Status: no public KozzyChat network has been deployed. Do not deploy the experimental MLS consensus repair to an existing database. The latest signed-trust onboarding build has an empty operator directory until real endpoints and independently verified keys exist.

## Pilot infrastructure
- OCI Always Free A1 (if available): 2 OCPUs, 12 GB RAM total, 200 GB block storage, 10 TB monthly outbound allowance. Select only resources labelled Always Free; do not upgrade to paid or enable paid resources automatically.
- Official eligibility: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Idle resources may be reclaimed, and capacity is not guaranteed. This is a pilot, not a durable independent network or SLA.
- Prefer one small invite-only pilot, initially at most 8 concurrent participants per room. Adapt bitrate and admission to measured bandwidth, CPU, relay allocations and quota; do not silently fall back to direct media. No verified quota enforcement has been implemented yet.
- A DNS name under an existing or free DNS domain, public reachability and trusted HTTPS certificate are required. Ordinary participants never configure these. TURN must be authenticated, destination-restricted and quota-limited. A separate independent TURN operator is preferable for metadata privacy; co-location on one VM is not anonymous against that operator.
- A1 is ARM64. The Node, Caddy and LiveKit container architecture and actual startup on ARM64 need verification before choosing it. Current successful build runners were x64.
- Start only after the full-client MLS and LiveKit integration gate passes, deployment firewall review and external relay-only tests. No real operator key or address should be bundled before out-of-band verification.

## Cost and privacy acceptance
- Software and ordinary user access free of charge; no ads, subscriptions or mandatory paid hosting. Infrastructure limits are real and transparent; no unlimited capacity promise.
- Use explicit quotas and monitoring on the operator side; do not collect per-user analytics. TURN egress and SFU egress can be separately billed depending on topology. Do not intentionally generate traffic to prevent idle-resource reclamation.
- Keep existing encrypted snapshot/export process and independent recovery keys offline. One free VM is still a single point of failure. Independent volunteer operators and actual federation remain required for the final product.
- No credentials or private keys in GitHub, bootstrap catalog, shared chat or diagnostic artifacts.
- GitHub Actions serves CI, not continuous chat hosting; the private repository's Actions allowance is separate and must be monitored.

## Minimum external action
A consenting operator must supply a real Always Free account/VM (or donated host), and the DNS and routing needed by that host. Account creation, verification and provisioning cannot be done by the repository connector. Do not share passwords or provider tokens in chat. Once an endpoint exists, verify operator fingerprints independently and publish descriptors only after the integration and external connectivity checks pass.
