# Documentation standard

## Format
English Markdown, descriptive headings and meaningful relative links to actual files; use Mermaid where helpful. Prefer standard Markdown links over Obsidian-only wikilinks. Existing links may be preserved or safely converted during migration; validate link targets and avoid incompatible syntax. Each project is an independent vault; no shared vault or sync is required. Optional YAML frontmatter may support stable IDs, type and status; do not duplicate facts in metadata. No mandatory problem statement.

## Information ownership

| Category | Owns |
|---|---|
| README | Brief entrypoint, actual capabilities and navigation |
| Definition | Concept, motivation, objectives, audience, scope and non-goals |
| Requirements | Expected behavior, non-functional constraints and acceptance conditions |
| Architecture | Technical boundaries, components, interfaces and flows |
| Development | Setup, build, run and test operations |
| Decisions | Significant choices, alternatives, rationale and consequences |
| Changelog (optional) | Release-facing changes |

Use links to the canonical details; overview summaries are allowed, conflicting duplication is not. Distinguish implemented, approved, proposed and unresolved information. Never invent requirements, evidence or progress. Linear holds task state; GitHub holds committed technical knowledge and history.

Update affected documents with the code in the same PR when feasible. Split large documents by meaningful concern, not by arbitrary file count. No required daily status files. See [Definition of Done](definition-of-done.md).
