# Requirements baseline

This is a descriptive baseline recovered from the existing [README](../README.md) and [smoke tests](../tests/smoke.mjs), not a new product approval.

- Separate host and participant views, invite-based sessions and single-participant locking.
- Host-controlled audiovisual playback and synchronization, including preview and immediate-apply modes.
- Preserve existing participant-presence, preview-duration and host-activity safeguards.
- Preserve mobile layout and existing local browser test behavior.
- No new collection or persistence of personal data without approval.

Remote-network reliability, security and privacy guarantees require separate verification. Existing smoke tests do not establish clinical safety or remote transport correctness.

## Session lifecycle

- Enforce one selected transport and participant per connection epoch.
- Apply complete host settings during execution and verify the participant's
  accepted configuration. Show pending and rejected changes separately.
- Require a new therapist START after STOP, loss or reconnection. Either
  endpoint stops on lost health. Unresolved verification stops execution.
- Keep local volume control, participant STOP and the existing preview, test
  and activity limits. Restore only validated settings across a host refresh.
- Follow the [session contract](protocol.md) and [verification plan](development.md).
