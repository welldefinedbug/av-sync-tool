# Current architecture

The application is static HTML, CSS and JavaScript. [index.html](../index.html) provides the entrypoint; [app.js](../app.js) coordinates UI and playback; [audio.js](../audio.js) handles audio; [sync.js](../sync.js) handles session and transport logic. [sw.js](../sw.js) and [manifest.webmanifest](../manifest.webmanifest) support browser application delivery.

PeerJS/WebRTC supports remote synchronization using external signaling and STUN/TURN services. BroadcastChannel supports same-browser communication. No project-owned backend is present. External service availability, metadata handling and network compatibility are not guaranteed. A future backend is an open decision, not part of this baseline.
