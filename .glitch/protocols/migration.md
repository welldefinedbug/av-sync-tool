# Migration and bootstrap protocol

## Preflight
Select only an explicitly approved candidate in the registry; confirm repository identity, default branch, current instructions, existing docs, tests/CI, branch rules, and Linear mapping. Read existing domain architecture and preserve it. Identify stricter existing permissions and conflicts; do not silently weaken them. Record a before-state inventory and proposed migration diff.

## Apply
1. Obtain owner approval for the scope and policy baseline revision; use a migration branch.
2. Preserve project document information ownership and history; map existing files to required categories, adding only missing content. Preserve or validate links for GitHub/Obsidian. No domain redesign.
3. Install the approved project-local policy bundle and receipt under .glitch/; add glitch.yml and agent entrypoints without deleting project-specific instructions.
4. Set up or propose stack-specific CI and PR template; verify provider/pricing constraints before changing branch protections or integrations. Keep credentials out of Git.
5. Validate link and manifest integrity, entrypoint discovery in each assigned cloud agent, existing tests and permissions. Report limitations and open conflicts.
6. Open a migration PR for human review; after merge verify the baseline and update registry activation. Do not authorize new work on a pending project solely because it appears in the registry.

For a new project, use the templates without fabricating requirements or prematurely selecting a stack. The same validation and activation steps apply.

See [repository standard](../standards/repository.md), [distribution and audit](distribution-audit.md) and [context](context-management.md).
