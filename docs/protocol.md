# Session protocol v1

## Transport and handshake

The originating PeerJS 1.5.4 connection uses `reliable: true`. The bundled
implementation sets `ordered: true` and leaves the retransmission count and
packet lifetime unlimited. BroadcastChannel preserves a sender's order within
one path. Separate transports have no shared delivery order. Discovery offers
the local channel first, then tries WebRTC. The host selects one participant
instance and one concrete path. There is no simultaneous fan-out of controls.
A change of path requires suspension and a fresh epoch.

Bootstrap messages contain `protocolVersion`, `sessionId`, `clientId`, `type`
and a random attempt identifier. CLIENT_HELLO initiates discovery. HOST_WELCOME
echoes the attempt and adds a cryptographically random connection nonce.
SESSION_LOCKED addresses a different caller while the slot is reserved.
The client accepts a welcome only for its current attempt and path, binds the
nonce and sends CONNECTION_ACK. The host waits for that ACK before sending
CONFIG_UPDATE. Duplicate discovery cannot replace an established connection.

The regular envelope contains `protocolVersion: 1`, `sessionId`, `clientId`
for routing, `connectionNonce`, `seq`, `type` and an object `payload`. Each
direction starts at sequence 1 per epoch. Receivers accept only increasing
positive safe integers, allowing gaps. They check the selected path, session,
participant, epoch, handshake phase, allowed direction and payload before
dispatch. Routing IDs, nonces and counters provide correlation and replay
filtering. They do not authenticate a person.

| Type | Sender | Payload |
| --- | --- | --- |
| CONNECTION_ACK | Client | audioReady boolean, visibility visible or hidden |
| CONFIG_UPDATE | Host | configVersion, configuration |
| CONFIG_ACK | Client | replyTo update sequence, appliedVersion, appliedConfig |
| CONFIG_NACK | Client | replyTo, rejectedVersion, appliedVersion (0 if none), reason |
| CONFIG_REPORT_REQUEST | Host | Empty |
| CONFIG_REPORT | Client | replyTo request sequence, appliedVersion, appliedConfig |
| START | Host | configVersion, theta in radians |
| STOP | Either | Empty for immediate stop. Host may request center animation with center true. |
| SESSION_ENDED | Either | Empty |
| HOST_PING | Host | pingId, permitted boolean, smoothed rtt in ms |
| CLIENT_PONG | Client | pingId, appliedVersion, configHash, status, theta, audioReady, visibility |

A false permission in a ping can stop playback. A true value never starts it.
Only correlated pongs refresh host health. A non-running report for a ping
issued after START clears host permission. The client uses incoming pings for
health. Heartbeats carry neither new settings nor executable state snapshots.

## Shared configuration

The following table gives the exact field order for compact JSON serialization.
The hash is lowercase hexadecimal SHA-256 of its UTF-8 bytes. Local output
controls, progress, transport and version metadata are excluded.

| Field | Accepted values |
| --- | --- |
| speed | Number from 0.4 to 2.8 in 0.1 steps |
| shape | orb, line |
| color | #22c55e, #38bdf8, #f59e0b, #fb7185, #f8fafc |
| soundMode | sweep, pulse, click, ticktock, silent |
| hz | Integer from 100 to 2000 |
| pitch | low, mid, high |
| autoStopPasses | 0, 20, 24, 30, 40 |

The host validates complete snapshots and increments the version on changes.
One update can be outstanding. Edits coalesce to the latest desired version.
The client validates without coercion, applies audio settings and updates the
visual target before taking a snapshot for hashing and acknowledgement.
The same version with identical values is idempotent when readback still
matches; a new application is needed if the outcome is uncertain or readback
has changed. Rejection reasons are INVALID_CONFIG, STALE_VERSION,
VERSION_CONFLICT and APPLY_FAILED. A normal rejection reports the prior version
only if it is known to be retained. Otherwise the NACK reports version 0.
A subsequent therapist request can retry a rejected setting with a new version
once verification has resolved; an uncertain outcome can also be recovered by
an explicit new connection or session.

ACK, PONG and full reports read the current software configuration from the
visual and audio state. A PONG hashes this readback, not the cached successful
configuration. Its positive version denotes the last successful application;
the hash (or the values in a full report) may differ and must also match.
An unreadable or uncertain result reports version 0 and a null hash in PONG,
and cannot provide an affirmative configuration report. Async replies check
readback, application snapshot and epoch again before sending. STOP processing
stays synchronous. The host matches
an ACK against the sent sequence, version and all values. A matching version
and digest on a subsequent pong can recover a missing ACK. A mismatch prompts
a full report. An unresolved check revokes permission and stops execution.
Late confirmation alone cannot restart it. A NACK identifying the confirmed
retained version resolves the pending check. When restoration throws, an
otherwise matching property readback is insufficient to establish that the
previous application is intact; a successful reapplication is needed.
Verification concerns software settings only and cannot measure physical audio
or visual output.

## Nominal timing

[Central timing values](../session.js) use milliseconds. Heartbeats run every
1,200 ms, health expires at 5,000 ms, and reconnect attempts share a 60,000 ms
window. Configuration transmissions are at least 100 ms apart in an epoch.
The 3,000 ms confirmation deadline begins with an outstanding transmission or
consistency check. Coalesced edits and report requests cannot extend it.
