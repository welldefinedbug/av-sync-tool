# Static session architecture

[index.html](../index.html) loads the vendored PeerJS library, the local audio engine,
the session model, synchronization managers and UI in that order. [sw.js](../sw.js)
keeps the network-first static allowlist. GitHub Pages or localhost provides the
secure browser context required for Web Crypto. External PeerJS signaling and
STUN/TURN availability, metadata handling and network compatibility remain outside
the application's control. There is no project-owned backend.

## Independent state and transitions

[session.js](../session.js) owns the session and connection transitions, settings
contract, hash and temporary host record. [sync.js](../sync.js) selects the path,
validates [protocol messages](protocol.md), coordinates confirmation and enforces
deadlines. [app.js](../app.js) owns the Turkish UI, local canvas animation, activity
checks and playback callbacks. [audio.js](../audio.js) synthesizes stereo output.

| State | Values | Owner and meaning |
| --- | --- | --- |
| Session | OPEN, TERMINATED | Each endpoint retires ended IDs for the lifetime of its document. |
| Connection | WAITING, CONNECTING, CONNECTED, DISCONNECTED | A host waits for a participant. Discovery or a pending handshake is connecting. Only an established epoch admits controls. |
| Stimulus | idle, running, stopping | Each local engine tracks animation separately. Stopping allows the existing return to center. |
| Permission | false, true | Only a therapist START referencing a confirmed version enables execution. |

A host click during transfer can wait for confirmation. STOP cancels that request.
The participant needs an open session, healthy connection, configuration applied
in this epoch and START permission. Audio unlocking remains a local browser
operation. The participant can stop immediately from the visible Durdur button.
The next therapist START requires no participant approval.

- **Stop** clears permission and stops playback. A normal host stop allows the
  center animation to finish. Participant stop and health failures cut playback
  locally before any notification. A stop preserves the session and settings.
- **Suspend** follows loss of the selected connection or heartbeat expiry. Both
  endpoints check their own deadlines. They clear permission and epoch state,
  retain settings and reserve the participant during the reconnect window. A new
  handshake must confirm settings again. Signaling loss alone can leave a healthy
  data channel intact.
- **Terminate** is idempotent. Ending, replacing or timing out a session cancels
  timers, releases transports and clears the host record. A message to the other
  endpoint is best effort. A new session always starts idle.

The host keeps desired, last sent and last confirmed snapshots. Draft preview
changes stay local. The live canvas follows the last confirmed settings while the
controls show requested values and a separate verification status. Speed changes
retain the participant's local smoothing. START sends the initial angle, with
half the measured round trip used for compensation. The host follows reported
participant progress using local receipt time and the existing phase correction.

## Refresh and limits

The host writes one tab-local `sessionStorage` record under `avsync.host.v1`
when desired settings change. It contains schema version 1, session ID, positive
configuration version, configuration and save timestamp. Restoration consumes
the record and validates its shape and values. A browser record alone cannot
prove continuity, so only settings carry over. Refresh creates a fresh invite,
version sequence and connection. There is no saved permission, participant ID,
progress, volume, history or cross-browser revocation service. Storage can be
unavailable. A participant reopening in a new document has a new instance ID
and may need a fresh invite.

Elapsed time uses local monotonic clocks. Background throttling or suspension
can delay callbacks and audio shutdown. Checks run again on visibility changes,
page restoration, message receipt and active frames. Timeouts are engineering
targets, with no real-time or clinical guarantee. See [verification](development.md).
