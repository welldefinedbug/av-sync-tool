# Distribution and audit protocol

## Distribution
Glitch holds the canonical policy sources. A release is a reviewed immutable Git revision with a human-approved version and distribution manifest; the precise release/tag mechanism remains open. Copy only declared files, keeping relative link structure. Project .glitch/ is managed; templates seed project-owned files and never overwrite them on policy updates.

Plan against the actual approved target baseline and project allowlist. Compare current installed files and expected digests; show a dry-run diff. If unmodified and already current, no change. If drift or conflict exists, stop and report; repair must be approved. Write only a task branch and create a policy-update PR. Human merges. Never auto-distribute to unregistered, pending or excluded repositories. A migration is separately authorized.

The installed receipt records the exact source commit, bundle version and per-file SHA-256 of exact bytes. Do not trust a mutable project receipt as the sole canonical reference. Check centrally against the approved Git revision. The distribution manifest and receipt formats are initial proposals.

## Audit
Read-only by default; separate detection from remediation.
- Integrity: missing, unexpected or altered managed files, source revision, receipt and approved version comparisons.
- Structural: config shape, required information categories, valid local links, agent discovery, CI and repository controls, Linear mapping.
- Semantic: review requirements, approved decisions and actual code; AI/human review, not a deterministic guarantee.

Report pass, fail, unverifiable, not applicable and update available distinctly. Project CI may check local structure and internal consistency; central audit verifies the trusted baseline. Protect the checker and rules if they are to enforce PR gates. No credentials or network access are needed for local structural validation alone.

Planned engine must be idempotent, bounded to explicitly registered targets and use least-privilege authentication. No implementation yet. See [security](../standards/security.md) and [migration](migration.md).
