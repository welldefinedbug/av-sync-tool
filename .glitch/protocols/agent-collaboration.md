# Agent collaboration protocol

| Role | Default responsibility |
|---|---|
| Human owner | Product goals, priorities, approved design, governance, merge and release authority |
| ChatGPT | Design assistant: requirements, architecture, feasibility, task preparation and review support |
| Claude Code | Coder: core, algorithms, backend, associated tests |
| Cursor | Application developer: UI, web/app integration and associated tests |
| Codex | Delegated implementation, review or testing support |
| Linear | Backlog and workflow tracking |
| GitHub | Technical source of truth and CI evidence |

These are responsibilities, not autonomous identities or permission grants. One human may perform Scrum accountabilities; agents are tools, not accountable people. Avoid having both agents implement the same task concurrently. Delegate by approved scope and component boundary. Reassignment uses the existing issue, branch/PR and checkpoint rather than copying chat history; maintain one active writer per branch.

Follow [authority](authority.md), [context](context-management.md) and [task lifecycle](task-lifecycle.md).
