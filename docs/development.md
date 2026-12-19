# Development

Use Node.js 22 as in [CI](../.github/workflows/smoke.yml).

```sh
npm ci
npm run check
npx playwright install chromium
npm test
```

The [smoke test](../tests/smoke.mjs) starts its own HTTP server and exercises browser UI, local synchronization, preview and mobile behavior. It is not a full remote-network or security test. Follow the existing cache-version convention in the [README](../README.md) when changing application assets.

Use the Glitch task and PR process. Do not deploy or merge without human approval; main may be used by static hosting.

## Session verification

`npm test` runs the following checks with the existing Node and Playwright
dependencies. Allow time for the actual preview and activity limits to elapse.

| Coverage | Automated checks |
| --- | --- |
| Lifecycle and storage | [Model tests](../tests/session.mjs) check permission, expiry, settings validation, canonical hashing and record consumption. |
| Protocol and timing | [Endpoint tests](../tests/protocol.mjs) use separate document contexts, controlled delivery and clock advances for loss, replay, duplicate messages, stale epochs, ACK recovery, rejection, report requests, coalescing, deadline expiry, current configuration readback, uncertain application results and delayed digests. |
| Browser interaction | [Smoke tests](../tests/smoke.mjs) exercise the same-browser limit, preview isolation, cooldown, instant changes, speed smoothing and mobile layout. |
| Local audio tests | [Audio tests](../tests/audio.mjs) check single and dual channel test cancellation, replacement and pending audio unlock. |
| Playback and reconnection | [Browser tests](../tests/browser.mjs) cover participant STOP, restart, an audio application failure, session creation error and recovery, refresh, record cleanup, channel replacement, paused host JavaScript and the remote activity timeout. |

The browser transport test routes signaling locally with Playwright and checks
the bundled PeerJS data-channel options. If Chromium finishes gathering without
any ICE candidates, the test prints a warning and uses an in-browser PeerJS
stand-in for the connection scenarios. A fallback run establishes no WebRTC
payload or external network result. The debugger pause exercises delayed
JavaScript independently of browser-specific tab throttling.

### Manual verification still required

1. Connect separate devices through the normal signaling service, including
   different networks and a relay path. Try a second participant. Interrupt
   each direction, restore connectivity inside the window, then repeat beyond
   60 seconds. Check both endpoints, the replacement invite and a fresh START.
2. Background each tab, lock a mobile screen, suspend/resume the OS and restore
   from browser history. Check local stopping, deadline handling on resume,
   activity confirmation and preview/test limits in each target browser.
3. Compare the canvas, phase correction, stereo channels, transitions between
   all sound modes, frequency and pitch settings, local volume and auto-stop
   with actual headphones and displays. Test fullscreen and keyboard/touch STOP.
4. Verify refresh, storage-disabled operation and static cache updates in
   supported browsers. Confirm both peers use protocol v1 and that settings
   and permission never transfer to an obsolete invite.
