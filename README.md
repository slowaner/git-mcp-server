<div align="center">
  <h1>@cyanheads/git-mcp-server</h1>
  <p><b>A Git MCP server for AI agents. STDIO & Streamable HTTP.</b>
  <div>28 Tools · 1 Resource · 1 Prompt</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-2.15.3-blue.svg?style=flat-square)](./CHANGELOG.md) [![MCP Spec](https://img.shields.io/badge/MCP%20Spec-2025--11--25-8A2BE2.svg?style=flat-square)](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2025-11-25/changelog.mdx) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-1.32.2-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Status](https://img.shields.io/badge/Status-Stable-brightgreen.svg?style=flat-square)](https://github.com/cyanheads/git-mcp-server/issues) [![TypeScript](https://img.shields.io/badge/TypeScript-^6.0.3-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.3-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

---

## Tools

HTTP deployments enforce explicit Host/Origin trust and bounded parsing, sessions,
streams and work. See [HTTP security configuration and compatibility](docs/security-http.md).

28 git operations organized into seven categories:

| Category                  | Tools                                                                                                                          | Description                                                                                                         |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| **Repository Management** | `git_init`, `git_clone`, `git_status`, `git_clean`                                                                             | Initialize repos, clone from remotes, check status, clean untracked files                                           |
| **Staging & Commits**     | `git_add`, `git_commit`, `git_diff`                                                                                            | Stage changes, create commits, compare changes                                                                      |
| **History & Inspection**  | `git_log`, `git_show`, `git_blame`, `git_reflog`                                                                               | View commit history, inspect objects, trace authorship, view ref logs                                               |
| **Analysis**              | `git_changelog_analyze`                                                                                                        | Gather git context and instructions for LLM-driven changelog analysis                                               |
| **Branching & Merging**   | `git_branch`, `git_checkout`, `git_merge`, `git_rebase`, `git_cherry_pick`                                                     | Manage branches, switch contexts, integrate changes, apply specific commits                                         |
| **Remote Operations**     | `git_remote`, `git_fetch`, `git_pull`, `git_push`                                                                              | Configure remotes, fetch updates, synchronize repositories, publish changes                                         |
| **Advanced Workflows**    | `git_tag`, `git_stash`, `git_reset`, `git_worktree`, `git_set_working_dir`, `git_clear_working_dir`, `git_wrapup_instructions` | Tag releases (list/create/delete/verify), stash changes, reset state, manage worktrees, set/clear session directory |

## Resources

| Resource                  | URI                       | Description                                                           |
| :------------------------ | :------------------------ | :-------------------------------------------------------------------- |
| **Git Working Directory** | `git://working-directory` | The current session working directory, set via `git_set_working_dir`. |

## Prompts

| Prompt          | Description                                                                               | Parameters                    |
| :-------------- | :---------------------------------------------------------------------------------------- | :---------------------------- |
| **Git Wrap-up** | Workflow protocol for completing git sessions: review, document, commit, and tag changes. | `changelogPath`, `createTag`. |

## Getting started

### Runtime

Works with both Bun and Node.js. Runtime is auto-detected.

| Runtime     | Command                                 | Minimum Version |
| ----------- | --------------------------------------- | --------------- |
| **Node.js** | `npx @cyanheads/git-mcp-server@latest`  | >= 20.0.0       |
| **Bun**     | `bunx @cyanheads/git-mcp-server@latest` | >= 1.2.0        |

### MCP client configuration

Add the following to your MCP client config (e.g., `cline_mcp_settings.json`).
Native Git runs on macOS and Linux. Use repositories and Git configuration
you trust to run with your account permissions.

```json
{
  "mcpServers": {
    "git-mcp-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["@cyanheads/git-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info",
        "GIT_BASE_DIR": "~/repos,~/projects"
      }
    }
  }
}
```

Bun users: replace `"command": "npx"` with `"command": "bunx"`.

The first `GIT_BASE_DIR` entry anchors relative repository paths. Use an
absolute path to select a repository under another entry, or use
`git_set_working_dir` and then pass `.` for the session directory. STDIO keeps
that selection in memory for the current connection.
Roots limit the paths accepted by the server. Git and its helpers run with the
operator's OS permissions.

For local Streamable HTTP, set `MCP_TRANSPORT_TYPE=http` and connect to
`http://127.0.0.1:3015/mcp`. The server listens only on `127.0.0.1`. Use
`MCP_HTTP_PORT` to choose another port. The same directory rules apply.

To authenticate HTTP requests with a locally signed token, set
`MCP_AUTH_MODE=jwt` and configure the shared secret, issuer, audience, and
repository grants. Send the token as `Authorization: Bearer <token>`. See
[authentication and sessions](docs/security/auth-sessions.md) for the required
claims and grant format.

See the [native Git execution policy](docs/security/git-execution.md) for
platform support and environment configuration.

## Features

Built on [`mcp-ts-template`](https://github.com/cyanheads/mcp-ts-template).

| Feature                      | Details                                                                                                                                                                                                                           |
| :--------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Declarative tools            | Define capabilities in single, self-contained files. The framework handles registration, validation, and execution.                                                                                                               |
| Error handling               | Unified `McpError` system for consistent, structured error responses.                                                                                                                                                             |
| Authentication               | Supports anonymous HTTP (`none`) and locally verified JWTs (`jwt`).                                                                                                                                                               |
| Pluggable storage            | Store state in memory (`in-memory`) or on disk (`filesystem`).                                                                                                                                                                    |
| Observability                | Local structured logging with Pino.                                                                                                                                                                                               |
| Dependency injection         | Built with `tsyringe` for decoupled, testable architecture.                                                                                                                                                                       |
| Cross-runtime                | Auto-detects Bun or Node.js and uses the appropriate process spawning method.                                                                                                                                                     |
| Provider architecture        | Pluggable git provider system. Current: CLI. Planned: isomorphic-git for edge deployment.                                                                                                                                         |
| Working directory management | Session-specific directory context for multi-repo workflows.                                                                                                                                                                      |
| Configurable git identity    | Override author/committer info via environment variables, with fallback to global git config.                                                                                                                                     |
| Commit signing               | Explicit signing by default for commits, tags, merges, rebases, cherry-picks, and pulls. Set `GIT_SIGN_COMMITS=false` to follow native Git signing config. Commit/tag creation runs once; required signing never retries unsigned. `signed` reports presence, not trust. |
| Safety                       | Destructive operations (`git clean`, `git reset --hard`) require explicit confirmation flags.                                                                                                                                     |

## Security

- All file paths are validated and sanitized to prevent directory traversal.
- Optional `GIT_BASE_DIR` restricts Git paths and repository metadata to one or more explicitly allowed directory trees.
- Git commands use validated arguments via process spawning — no shell interpolation.
- Authenticated HTTP uses local JWT with an explicit issuer and audience, bounded tokens, and exact principal repository grants. See [authentication and sessions](docs/security/auth-sessions.md).
- Optional rate limiting via the DI-managed `RateLimiter` service.
- Audit events use an allowlisted, payload-free schema with keyed correlations.
  See [Git integrity, signing and safety semantics](docs/security-integrity.md).

## Configuration

For native signing policy, set `GIT_SIGN_COMMITS=false`. The CLI provider
preserves Git's system, global, repository, and conditional-include configuration,
including `commit.gpgSign`, `tag.gpgSign`, `tag.forceSignAnnotated`, `gpg.format`,
and `user.signingKey`. It does not disable signing or choose a different key.
Configured signing failures propagate. With `GIT_SIGN_COMMITS=true` (the default),
signing is explicitly requested and commit/tag creation fails without an
unsigned retry. Each creation runs once so hooks cannot repeat on fallback.
Commit/tag `signed` reports signature presence, not cryptographic validity or
verifier trust. Native policy remains active from the first attempt when
`GIT_SIGN_COMMITS=false`.

The standalone server writes logs locally and ignores legacy OTLP exporter settings.

All configuration is validated at startup in `src/config/index.ts`. Key environment variables:

| Variable                       | Description                                                                                                                                                                                                  | Default     |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| `MCP_TRANSPORT_TYPE`           | Transport: `stdio` or `http`.                                                                                                                                                                                | `stdio`     |
| `MCP_SESSION_MODE`             | HTTP session mode: `stateless`, `stateful`, or `auto`.                                                                                                                                                       | `auto`      |
| `MCP_RESPONSE_FORMAT`          | Response format: `json` (LLM-optimized), `markdown` (human-readable), or `auto`.                                                                                                                             | `json`      |
| `MCP_RESPONSE_VERBOSITY`       | Detail level: `minimal`, `standard`, or `full`.                                                                                                                                                              | `standard`  |
| `MCP_HTTP_PORT`                | HTTP server port.                                                                                                                                                                                            | `3015`      |
| `MCP_HTTP_HOST`                | HTTP listen address. Accepts only `127.0.0.1`.                                                                                                                                                               | `127.0.0.1` |
| `MCP_HTTP_ENDPOINT_PATH`       | MCP request endpoint path.                                                                                                                                                                                   | `/mcp`      |
| `MCP_AUTH_MODE`                | HTTP authentication mode: `none` or `jwt`.                                                                                                                                                                   | `none`      |
| `STORAGE_PROVIDER_TYPE`        | Storage backend: `in-memory` or `filesystem`.                                                                                                                                                                | `in-memory` |
| `MCP_LOG_LEVEL`                | Minimum log level: `debug`, `info`, `warn`, `error`.                                                                                                                                                         | `info`      |
| `GIT_SIGN_COMMITS`             | Explicit signing for commits, tags, merges, rebases, cherry-picks, and pulls; `false` defers to native Git config. Commit/tag creation never retries unsigned; inspect actual `signed` presence separately from verification. | `true`      |
| `GIT_AUTHOR_NAME`              | Git author name. Aliases: `GIT_USERNAME`, `GIT_USER`. Falls back to global git config.                                                                                                                       | `(none)`    |
| `GIT_AUTHOR_EMAIL`             | Git author email. Aliases: `GIT_EMAIL`, `GIT_USER_EMAIL`. Falls back to global git config.                                                                                                                   | `(none)`    |
| `GIT_BASE_DIR`                 | Comma-separated absolute directories; the first anchors relative paths. Tilde expansion is supported. Filesystem roots and literal commas are disallowed.                                                    | `(none)`    |
| `GIT_WRAPUP_INSTRUCTIONS_PATH` | Path to custom markdown file with workflow instructions.                                                                                                                                                     | `(none)`    |
| `MCP_AUTH_SECRET_KEY`          | Random shared secret of at least 32 UTF-8 bytes for `jwt` mode.                                                                                                                                              | `(none)`    |

With `filesystem`, `STORAGE_FILESYSTEM_PATH` sets the storage directory. It
defaults to `./.storage`.

## Running the server

### Via package manager (no install)

```sh
npx @cyanheads/git-mcp-server@latest
```

Provide configuration through inherited environment variables or your MCP client
config. The server does not load a `.env` file. When using native Bun, launch
from a trusted directory and follow the [Bun startup guidance](docs/security/git-execution.md#supported-platforms-and-repository-trust).

### Local development

```sh
# Build and run
npm run rebuild
npm run start:stdio   # or start:http

# Dev mode with hot reload
npm run dev:stdio     # or dev:http

# Checks and tests
npm run devcheck      # lint, format, typecheck
npm test
```

## Project structure

| Directory                   | Purpose                                                           |
| :-------------------------- | :---------------------------------------------------------------- |
| `src/mcp-server/tools`      | Tool definitions (`*.tool.ts`). Git capabilities live here.       |
| `src/mcp-server/resources`  | Resource definitions (`*.resource.ts`). Git context data sources. |
| `src/mcp-server/transports` | HTTP and STDIO transport implementations, including auth.         |
| `src/storage`               | `StorageService` abstraction and provider implementations.        |
| `src/services`              | Git service provider (CLI-based git operations).                  |
| `src/container`             | DI container registrations and tokens.                            |
| `src/utils`                 | Logging, error handling, performance, security utilities.         |
| `src/config`                | Environment variable parsing and validation (Zod).                |
| `tests/`                    | Unit and integration tests, mirroring `src/` structure.           |

## Response format

Configure output format and verbosity via `MCP_RESPONSE_FORMAT` and `MCP_RESPONSE_VERBOSITY`.

JSON format (default, optimized for LLM consumption):

```json
{
  "success": true,
  "branch": "main",
  "staged": ["src/index.ts", "README.md"],
  "unstaged": ["package.json"],
  "untracked": []
}
```

Markdown format (human-readable):

```
# Git Status: main

## Staged (2)
- src/index.ts
- README.md

## Unstaged (1)
- package.json
```

The LLM always receives the complete structured data via `responseFormatter` — full file lists, metadata, timestamps —
regardless of what the client displays. Verbosity controls how much detail is included: `minimal` (core fields only),
`standard` (balanced), or `full` (everything).

## Development guide

Use the Bun version in `packageManager` to install development dependencies. Use Node.js 22.13 or later on a supported LTS line for `devdocs` and linting. The shipped server supports Node.js 20.

Repomix 1.19.0 expects the tar 7 stream API. Its Bun patch passes the compressed archive to tar 8 as input and preserves repomix’s path stripping and binary-file filter. TypeDoc 0.28.20 has a separate patch for directory traversal with minimatch 11’s partial matching API. Recheck both patches when updating these tools. Depcheck uses the callable CommonJS export from minimatch 3.1.5.

See [`AGENTS.md`](AGENTS.md) for architecture, tool development patterns, and contribution rules.

## Testing

Tests use [Bun's test runner](https://bun.sh/docs/cli/test) with Vitest compatibility.

```sh
bun test              # Run all tests
bun test --coverage   # With coverage
bun run devcheck      # Lint, format, typecheck, audit
```

## Roadmap

The server uses a provider-based architecture for git operations:

- **CLI provider** (current) — Full 28-tool coverage via native git CLI. Requires local git installation.
- **Isomorphic git provider** (planned) — Pure JS implementation using [isomorphic-git](https://isomorphic-git.org/).
- **GitHub API provider** (maybe) — Cloud-native operations via GitHub REST/GraphQL APIs, no local repo required.

## Contributing

Issues and pull requests are welcome. Run checks before submitting:

```sh
npm run devcheck
npm test
```

## License

Apache 2.0. See [LICENSE](./LICENSE).

---

<div align="center">
  <p>Built with the <a href="https://github.com/cyanheads/mcp-ts-template">mcp-ts-template</a></p>
  <p>
    <a href="https://github.com/sponsors/cyanheads">Sponsor this project</a> ·
    <a href="https://www.buymeacoffee.com/cyanheads">Buy me a coffee</a>
  </p>
</div>

### Multiple allowed Git roots

`GIT_BASE_DIR` accepts one path (backward compatible), or comma-separated paths:

```json
{
  "GIT_BASE_DIR": "/absolute/repos, /absolute/worktrees/project"
}
```

Entries are trimmed, normalized, and deduplicated in order. Empty entries,
relative paths, and filesystem roots such as `/` are configuration errors.
An unset value keeps the existing unrestricted-root behavior. Use entries
without literal commas.
Relative repository paths resolve only against the first root, never by searching
all roots. Absolute paths may be inside any root. `.` still uses the stored working
directory; it does not select the first root automatically. Stored directories
are checked again on each tool operation, so removing a root does not preserve
old access through a cached cwd. `git_set_working_dir` validates before repository
inspection, initialization, or persistence. Clone destinations/local sources and
worktree add/remove/move paths use the same allowlist. Relative extra worktree
paths resolve against the selected repository cwd, as Git expects.

With roots configured, Git repository discovery stops at the allowed trees.
A linked worktree and its shared repository metadata must both be under allowed
roots. Symlinks beneath an allowed root are rejected. Run the server with
repositories you trust and use OS isolation if untrusted users can concurrently
change those trees. Restart the server to apply configuration changes.
