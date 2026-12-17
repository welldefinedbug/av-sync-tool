# Git workflow protocol

Before work, confirm assigned repository and branch, inspect uncommitted changes, and fetch current remote state. Start from the intended approved baseline; use a distinct task branch/cloud checkout. If the workspace is dirty or branches diverge, preserve changes and stop or resolve only with authorization.

Use a descriptive branch containing the Linear ID when available (e.g. feature/ABC-123-short-name). Keep commits focused. When pausing or finishing, preserve task changes in the authorized branch, verify the push, and report the exact commit or PR. No force push, destructive reset, or unrelated branch modification.

Open a linked PR with scope, validation, documentation and limitations. The owner authorizes merge; use squash merge as the preferred default where appropriate and delete merged task branches only under approved repository settings. Do not assume branch protection exists. CI failures block completion; report unavailable controls. A non-code review can use the same evidence trail.

For Glitch foundation bootstrap only, the initial owner-authorized repository initialization may be committed directly to main before the normal workflow is established. This does not permit routine direct updates or migration to unrelated repositories.

See [authority](authority.md) and [Definition of Done](../standards/definition-of-done.md).
