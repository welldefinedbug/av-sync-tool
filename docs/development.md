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
