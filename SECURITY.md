# Security Policy

## Reporting a Vulnerability

Please report vulnerabilities privately via [GitHub Security Advisories](https://github.com/zgl95116-sys/openaside/security/advisories/new) rather than public issues.

You can expect an acknowledgment within a week. Please include reproduction steps and affected versions.

## Scope Notes

OpenAside runs locally and spawns a user-configured agent CLI. Things we consider security-relevant:

- Card URLs or agent output causing execution of local files or non-http(s) schemes.
- Prompt content reaching destinations other than the configured agent command.
- Path traversal or writes outside `ASIDE_DATA_DIR`.
- The renderer gaining Node.js capabilities (it must stay `contextIsolation: true`, `nodeIntegration: false`).

Data sent to your agent provider by design (screen summaries, goals, feedback samples) is documented in [docs/privacy.md](docs/privacy.md) — that flow itself is not a vulnerability, but anything exceeding it is.
