# Product acceptance: install, launch, communicate

Status: binding V5 product direction, not a release approval.

The product must offer Discord-like onboarding, voice channels and screen sharing; end-to-end encryption; unlinkable-by-design identities where possible; and independent operators rather than mandatory dependence on one company. Absolute anonymity is not a claim.

## Normal user journey
1. Install the signed application and launch it on a clean Windows or Ubuntu account.
2. Create a local pseudonymous identity or open a contact/room invitation.
3. Select a usable independently operated service from an authenticated, locally bundled or securely refreshed bootstrap directory. No domain, Docker, modem, certificate, terminal, or descriptor file entry is required for this normal path.
4. Join the invitation's authenticated service and room. Display trust and privacy limitations in plain language. Never transfer identity keys or join another room on silent failover.
5. Exchange encrypted messages, join a voice channel, and share screen and system audio.

Self-hosting, explicit server descriptor import, and manually configured relays remain advanced optional paths. Existing registration gates must not be removed merely to simplify onboarding; public onboarding needs separate abuse-resistant enrollment design.

## Infrastructure and trust
- Independent always-on operators must supply actual HTTPS/API, media SFU and TURN capacity. GitHub Actions is CI only, not a public production service. No production endpoints or operator keys have been established as of this decision.
- A future bootstrap catalog must authenticate operator descriptors using trust anchors independently provisioned with the signed client or explicitly trusted by the user; a descriptor must not establish its own trust. No unauthenticated dynamic discovery or silent downgrade. Support multiple independent catalogs/operators, rotation/expiry/revocation and outage behavior. Avoid probing all hosts, tracking IDs and reporting usage.
- Invite links must bind the intended server and trust context, carry no private signing keys, and must not silently disclose identity to unrelated operators.
- Independent server profiles currently are not federation. Same-room cross-operator communication and continuity require a reviewed MLS state/event consistency design; stale snapshots must never be automatically restored as live state.
- TURN-only media protects peers from directly learning client addresses, not the TURN operator or global traffic correlation. Signaling protection must be independently verified. No direct-media fallback in mandatory relay mode.
- Operator costs and capacity are real; there is no commitment to an unlimited free public network without funded or volunteer infrastructure.

## Required evidence before stable release
- Clean-machine signed installation and onboarding without manual network configuration; at least two independent usable operators; no single mandatory discovery endpoint.
- Two full KozzyChat clients exchange MLS messages and encrypted LiveKit audio/video; membership removal and reconnect cannot disclose media or reuse stale authorization.
- Actual screen/system-audio capture on Windows and Ubuntu (Wayland/X11), sustained 1080p60 target on suitable hardware/network and measured latency/CPU/GPU. Global PTT and noise suppression remain open.
- Packet capture and negative tests for relay/direct fallback and signaling leakage, secure key storage, invitation replay, server/metadata privacy, update signatures and rollback.
- Documented operator outage and federation tests; independent security review. No claim of perfect anonymity or production safety until limitations and test evidence are published.

## Evidence already available
- Native build run 46368439087: Windows EXE and Ubuntu DEB generated, unsigned development artifacts only; 145 Windows tests passed (8 skipped), 153 Ubuntu tests passed; dependency audit reported zero known findings and Electron smoke passed.
- TURN media integration run 46369205681: isolated real coturn and two synthetic Chromium WebRTC peers, both relay-only, audio packets and video frames received on both ends; direct configuration rejected. Received video resolutions 640x360 and 320x180. This is not an MLS/LiveKit end-to-end test, an actual desktop capture test or a 1080p60 benchmark.
- Current source still requires first-run descriptor import and registration gate; no hosted public network, automatic bootstrap, federation or production update trust is present.

Feature freeze: prioritize this acceptance journey and real integration over new version numbers. Do not mark a planned feature or a CI smoke test as a production security guarantee.
