# Free Network & Deployment — operator runbook

Status: engineering pilot only; not a public network or production approval.

## What is automated

`deploy/pilot-prepare.py` prepares a fresh extracted KozzyChat source tree offline. It does not install software, create a cloud resource, start Docker, publish a server descriptor or change an existing deployment. It delegates LiveKit configuration generation to the original setup.sh.

Defaults: HTTPS 443, mandatory relay-only media, 8 participants/room, 8 groups, 32 registered devices, 8 rooms/group, 900-second TURN credentials, 24-hour audit retention. These are admission/retention defaults, not a guaranteed cloud bandwidth cap. The operator must enforce external resource quotas separately.

## Operator handoff (NOT for ordinary chat users)

1. Obtain a real independently operated host using a free allowance or donated resources. Confirm provider limits, account restrictions and potential reclamation. No paid resources are authorized by this project decision.
2. Obtain a real DNS hostname and a separately administered, authenticated TURN service with the required peer restrictions, allocation/bandwidth limits and reachable routes to the SFU. The current preparation tool expects an existing external TURN service; a public co-located TURN deployment is not yet supported by this tool.
3. Work with a reviewed fresh source package, not a live database or an existing .env. Experimental GroupInfo consensus must not be installed over older databases; compatibility and release review remain mandatory.
4. Run the preparation script locally on the operator host. Use the actual DNS hostname and operator ACME email. Enter the TURN shared secret only at the hidden prompt; never put it into GitHub, a URL or chat.

```sh
python3 deploy/pilot-prepare.py --source /path/to/fresh-source --domain YOUR_REAL_HOSTNAME --email YOUR_OPERATOR_EMAIL --turn-url 'turns:YOUR_REAL_RELAY:5349?transport=tcp'
```

The command does not start services. Review the generated private .env, runtime/livekit.yaml and existing Docker Compose deployment. Review ingress, egress, ACME certificate issuance, NAT, authenticated TURN reachability, image digests, capacity and backup/recovery before any launch. Do not expose the app's port 3000 or the LiveKit management/API port 7880 to the Internet. Review required SFU media ports separately; a published port is not evidence that the client's relay-only policy is enforced.

The readiness workflow builds and checks native amd64 and arm64 Node/SQLite, LiveKit, Caddy and TURN binary availability. Its temporary internal HTTP readiness check is not a public TLS, external relay, capacity, actual screen capture or privacy audit. Pilot preparation regression tests cover private file permissions, new independent keys, invalid inputs and refusing overwrite.

## Publishing and bootstrap

Publish no production anchor or descriptor until the operator proves control of the endpoint, external connectivity and its independently verified signing-key fingerprint. Keep the private descriptor signing key offline. The catalog must not accept its own trust anchor.

The current client catalog is empty. Ordinary users cannot join a public KozzyChat network until a real operator is ready. An optional second independent operator is required to demonstrate resilience; separate server profiles alone are not federation.

## Remaining release blockers

- Experimental MLS protocol compatibility and migration; full Windows/Linux packaging and regression suite on the intended release.
- Live external TURN and TLS validation, network capture and independent security review.
- Tested resource limiting and external cloud quota enforcement; no unlimited free usage promise.
- At least one real pilot host and relay with consent; no cloud account access through GitHub Actions. Do not use CI as a persistent server.
- Full zero-configuration end-user enrollment, trusted bootstrap, federation, screen/system audio and 1080p60 testing.
