# Agent instructions

Read [authority](.glitch/protocols/authority.md), [task lifecycle](.glitch/protocols/task-lifecycle.md), [Git workflow](.glitch/protocols/git-workflow.md), [security](.glitch/standards/security.md) and [Definition of Done](.glitch/standards/definition-of-done.md) before acting. Read [project documentation](docs/README.md) for the assigned task.

Authorized maintainers use the private task registry for operational mapping. External contributors use the public repository contribution process; private task access is not required. GitHub holds technical decisions. ChatGPT supports design; Claude Code handles delegated core/backend work, Cursor application work, Codex alternate implementation or review. Work on an explicitly delegated branch; commit, push and open PRs within that scope. Human approval is required for merge, deployment, architecture, dependencies, safety behavior and product changes.

Preserve the current static application, Turkish UI, MIT license and existing safeguards. Do not claim clinical efficacy, medical-device compliance or guaranteed privacy. Do not introduce patient data collection, authentication services or backend infrastructure without approval. This repository is public: never include secrets, session links, patient information or private task details.

Run the checks in [development](docs/development.md). Report actual results and limitations. Do not edit managed .glitch files directly.
