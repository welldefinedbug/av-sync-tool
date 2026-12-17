# Task lifecycle protocol

A lightweight Scrum-inspired workflow; the human retains product accountability. Linear is the backlog and work-state authority. A Cycle may represent a sprint; cadence and team mapping are configurable.

| State | Entry or activity |
|---|---|
| Backlog | Idea or need identified |
| Discussion | Design/refinement; resolve blockers and dependencies |
| Ready | Owner approves scope, references, constraints and verifiable acceptance criteria |
| In Progress | Explicitly delegated; isolated task branch |
| In Review | Linked PR and verification evidence |
| Approved | Human accepts the reviewed output |
| Done | Integrated baseline and Definition of Done met |

Blocked is a label or explicit state with reason. Testing may be a separate state only where an independent testing process exists. A failed review returns to In Progress; scope changes return to Discussion. Release-specific work is Done only after the specified release criteria are met.

Use Linear issue ID in branch/PR title or supported linking mechanism. Configure native GitHub linkage where available; ensure automation does not mark a task done on an unrelated or partial PR merge. Multiple PRs and non-code tasks require explicit completion criteria.

Planning: choose a goal and a small backlog. Daily/as-needed: inspect blockers and evidence. Review: inspect the usable increment. Retrospective: improve process and cost. Do not require artificial meetings or duplicate reports.

See [Git workflow](git-workflow.md), [authority](authority.md) and [Definition of Done](../standards/definition-of-done.md).
