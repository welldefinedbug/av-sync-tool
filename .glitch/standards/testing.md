# Testing standard

Define verification proportional to task risk and project maturity. Add regression tests for changed behavior where feasible; use unit, integration, contract, security and end-to-end tests as relevant. Preserve existing tests and report actual commands/results, skipped tests and limitations.

Project CI should run stack-specific checks against PRs. Avoid universal coverage percentages or pretending a test exists. Documentation-only changes require link/reference and configuration validation rather than irrelevant runtime tests. A passing build is not proof of semantic policy compliance.

See [Definition of Done](definition-of-done.md) and [security](security.md).
