# NodEx 6.0.0 — Self-Hosted & Browser Edition

NodEx (formerly KozzyChat) 6.0.0 — release of the validated self-hosted V6 line. Final baseline run [46808332904](https://github.com/kozahan0-coder/KozzyChat/actions/runs/46808332904) passed all required jobs. Source baseline: RC4 `7686628e9f775cbcf962e2190175b78ba14120c9`; GitHub Actions run [46790914869](https://github.com/kozahan0-coder/KozzyChat/actions/runs/46790914869), all required jobs successful. The original final promotion changed version strings, package labels, CI soak scheduling and documentation only; the RC4 media, authentication and encryption engine is unchanged. V5 remains on its existing branch.

## Verified in automated tests

- Up to four local Electron participants; encrypted messages delivered all-to-all; verified MLS membership and media binding.
- Four participant, two-hour synthetic microphone test: 7,200,005 ms; 720 samples, all 12 incoming audio routes advancing; eight processes; combined working set 1,740,016 KiB initially and 1,909,528 KiB finally, peak 1,918,688 KiB. Combined working sets can include shared memory; this is not per-device RAM or proof of absence of memory leaks.
- RNNoise, synthetic screen/system audio, reconnect, X11 PTT and native PulseAudio isolation; Wayland portal protocol mock.
- Actual HTTPS browser guest and MLS chat over disposable Quick Tunnel; authenticated local TURN relay-only connection.
- Windows and Ubuntu 24.04 installation, sandbox startup and uninstall on CI runners.

## High-resolution sharing measurements

All three added profiles functioned over local synthetic WebRTC. These are selectable capture targets, not guaranteed delivered performance.

| Target | Measured receiver | Target attained |
|---|---|---|
| QHD 2560×1440 / 60 FPS | 1280×720 / 60 FPS | No |
| UW 3440×1440 / 60 FPS | 3440×1440 / 26 FPS | No |
| UHD 3840×2160 / 60 FPS | 3840×2160 / 22 FPS | No |

Software-oriented CI fixture disables hardware acceleration; actual AMD GPU support and physical monitor capture require testing on user hardware. No 2K60, UW60 or 4K60 delivery guarantee. Native PulseAudio per-stream capture is qualified by the isolation fixture; PipeWire per-application capture remains disabled. Real GNOME/KDE Wayland shortcut behavior is not yet physically verified.

## Intended use and limits

Install on host Windows x64 or Ubuntu amd64, open application, approve creating a private server, generate a one-use invite, share it privately. Guests open the HTTPS link in a supported browser, enter a nickname and explicitly consent to media. No account or paid infrastructure is necessary for basic setup. Host must stay online. Quick Tunnel is temporary, without SLA. Direct peers can see each other's IP addresses; nickname-only identity is not network anonymity. Restrictive NAT/CGNAT may prevent calls, requiring a separately supplied TURN server; no automatic paid or insecure fallback. A new host session uses a fresh origin/room. Browser guests trust the host-supplied application code. Installer unsigned; no independent cryptographic/security audit. Physical WAN media, AMD acceleration, and full-resolution 60 FPS are unqualified. Test on real machines before relying on it.

## Final gate

Run the existing unit/security checks, high-resolution matrix, two-client and four-client integration checks, TURN and public HTTPS checks, and both installer verification jobs. Since RC4 completed its two-hour test without failure and the media engine is unchanged, use the default short mesh regression for this metadata-only promotion; the two-hour test is available through workflow_dispatch extended_soak. NodEx rebrand rebuilds and verifies the installers before publication. The repository remains private. The legacy installation identifiers are retained for compatible upgrades.

## Downloads
- `NodEx-6.0.0-Windows-x64-Setup.exe`
- `NodEx-6.0.0-Ubuntu-amd64.deb`
- `SHA256SUMS.txt`

Download from the release assets; verify SHA-256 before installing. Windows SmartScreen may warn because the setup is unsigned. On Ubuntu install with `sudo apt install ./NodEx-6.0.0-Ubuntu-amd64.deb`.
