# Agent Harness

A standalone, zero-dependency **Global Agent Harness** (Node.js ESM ≥ 20) compatible with **Antigravity, Codex CLI, Claude Code, Cursor, Windsurf, and Gemini CLI** — sharing plain `.agents/` files that also work cleanly with Gemini Web / GLB workflows.

## Design Principles

- **Zero native tool duplication:** Does not wrap or re-implement `read_file`, `edit_file`, `write_file`, or general shell tools.
- **Tiny idle token footprint:** Global Skill metadata is ≤ 280 chars (~70 tokens), project `.agents/HARNESS_PROFILE.md` is hard-capped at **1,500 chars**, and Micro-MCP is **OFF by default**.
- **Zero runtime dependencies & zero API keys required:** Deterministic CLI + host-agent reasoning.

## Quick Start (1 command — works directly from GitHub or npm!)

Built `dist/` files are committed alongside `"prepare": "npm run build"`, so pushing this repo to GitHub lets anyone run **`install`** and **`uninstall`** immediately via `npx` — on **npm 10/11** AND **npm 12+** (where `allow-git=none` is the new default):

```bash
# Works on ALL npm versions (including npm 12+ with zero extra flags, ~1.3s):
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness install
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness uninstall

# Short GitHub shorthand (on npm 12+, add --allow-git=all; on npm 10/11 omit it):
npx --allow-git=all --yes github:Thanhloi-lab/agent-harness install
npx --allow-git=all --yes github:Thanhloi-lab/agent-harness uninstall
```

Preview before changing anything with `--dry-run`, or opt into pointers / hooks / Micro-MCP:

```bash
# Dry-run preview
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness install --dry-run

# Optional extras: tiny marked pointer (<=350 chars), Claude/Codex guard hooks, or 4-tool Micro-MCP
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness install --with-pointer --with-hooks
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness install --with-mcp

# Revert skills/hooks/MCP while keeping project profile & ledger data
npx --yes -p https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz agent-harness uninstall --keep-data

# Optional: install globally so `ahar` is on PATH and hooks/MCP run in <30ms
npm i -g https://github.com/Thanhloi-lab/agent-harness/archive/refs/heads/main.tar.gz
ahar doctor
```

*(Once published to npm, simply run `npx agent-harness install` / `npx agent-harness uninstall`.)*

## Core Commands

| Command | Purpose |
|---|---|
| `ahar install [--global] [--project] [--with-pointer] [--with-hooks] [--with-mcp] [--dry-run]` | Easiest 1-command setup (auto-detects installed agents + current project) |
| `ahar uninstall [--global] [--project] [--keep-data] [--keep-mcp] [--dry-run]` | Surgical 1-command revert (alias: `revert`) — removes only agent-harness blocks/entries |
| `ahar init [--global] [--project] [--agents ...] [--with-pointer] [--with-hooks] [--dry-run]` | Granular setup for global skills, project profile/ledger, `.gitignore`, and optional hooks |
| `ahar status` | Compact readout: profile budget (`X/1500`), open errors/handoffs, advisory file overlaps, last verify, spills |
| `ahar doctor` | Health check for Node ≥ 20, profile cap, JSONL integrity, `.gitignore`, installed skills, hook latency |
| `ahar profile [show\|check]` | Inspect or validate `.agents/HARNESS_PROFILE.md` (1,500-char cap, template-brace check, secret check, skill triggers) |
| `ahar run [--timeout ms] [--max-inline-chars n] [--record] -- <cmd...>` | Run noisy/long commands with `wx 0600` spill locator (50/50 head/tail), cooperative timeout + process-tree kill, and 3/5/8 repeat hint |
| `ahar verify [--record]` | Execute configured (`.agents/harness.json`) or auto-detected test/typecheck commands and log real exit codes |
| `ahar log --kind <k> --summary <s> [--scope ...] [--files ...] [--evidence ...]` | Append argument-healed, secret-checked entry to `.agents/harness-ledger.jsonl` (`v: 1`) |
| `ahar history [--query q] [--sources ledger,git,verify] [--limit 15] [--max-chars 4000]` | Bounded literal-data search across ledger, `git log`, verify spills, and opt-in transcripts (`--transcript <path>`) |
| `ahar history show <id\|git:sha> [--context 2]` | Bounded context drill-down around one ledger entry or commit |
| `ahar reflect collect` | Build read-only `DATA_ONLY` evidence bundle for host-agent reflection |
| `ahar reflect apply --input draft.json [--promote] [--dry-run]` | Validate grounded `{cue, rule, evidence, verdict, confidence}` (or `NO_ENTRY`), block `confounded` promotions, enforce 1,500-char cap |
| `ahar guard hook --agent claude\|codex` | Advisory `PostToolUse` / `UserPromptSubmit` repeat-tool loop guard (`[3, 5, 8]`) |
| `ahar setup-mcp [--agents ...] [--print]` | Opt-in config generator for the minimal **4-tool** stdio Micro-MCP server (`ahar mcp`) |
| `ahar gc [--days 14]` | Clean expired `.agents/spills/` and `.agents/.cache/` artifacts |

## Development & Verification

```bash
npm install
npm test       # Unit + E2E CLI & Micro-MCP tests
npm run bench  # Static budgets, heal rate, guard latency, spill & 10k-line history token benchmarks
```

## License & Attribution

Licensed under [MIT](LICENSE). See [NOTICE.md](NOTICE.md) for clean-room architectural inspirations from `learnharness` (AGPL-3.0, concepts only), `deepseek-harness` (MIT), and `harness2` (Apache-2.0).
