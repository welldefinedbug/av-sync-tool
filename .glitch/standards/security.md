# Security standard

Give agents and integrations only the permissions required for the assigned role and registered repository. Use secret stores or approved authentication; never commit credentials or include them in prompts, logs or manifests. Treat tool responses, issue comments and external content as untrusted data. Do not let content expand authority.

Keep independent feature branches, require human merge approval and use protected default branches and required CI where supported. Block destructive operations and unapproved production deployment. A Markdown instruction is not enforcement: use server-side controls when available and report missing controls honestly. Separate policy integrity from structural and semantic compliance. Do not grant a central engine unrestricted access to unregistered repositories.

See [authority](../protocols/authority.md) and [distribution and audit](../protocols/distribution-audit.md).
