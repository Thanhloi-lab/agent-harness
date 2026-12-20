# Agent Harness Data Schema Reference (v1)

## `.agents/HARNESS_PROFILE.md` (Hard Cap: 1,500 chars)

Keep four concise sections:
- `## Workspace`: Verified build/test/lint commands and key paths.
- `## Invariant`: Cross-task procedural rules (verification order, platform traps).
- `## Domain`: Project-specific invariants and terminology.
- `## Triggers`: 1-line triggers naming project skills or scripts.

If adding a rule pushes total length over 1,500 chars, trim or merge an older rule first.

## `.agents/harness-ledger.jsonl` (Schema `v: 1`)

One UTF-8 JSON object per line:
- `v`: `1` (required; newer unknown versions are rejected, never guessed)
- `id`: `hl_<base36>_<hex>` (generated automatically)
- `ts`: ISO-8601 UTC timestamp
- `kind`: `error | fix | verify | decision | lesson | handoff | note`
- `agent`: e.g. `antigravity | codex | claude | cursor | windsurf | gemini | human | glb`
- `scope`: `invariant | domain | workspace`
- `status`: optional `open | resolved | verified | superseded`
- `summary`: 1-line text (≤ 240 chars)
- `tags`: optional string[] (lowercase membership tags)
- `files`: optional repo-relative paths (`/` separators, no `..`)
- `evidence`: `{ ref?, cmd?, exitCode?, commit?, spill?, excerpt? }`
- `lesson` (required when `kind === "lesson"`):
  - `cue`: situation pattern where the rule applies
  - `rule`: checkable action to take
  - `verdict`: `helped | hurt | no_effect | confounded`
  - `confidence`: `high | medium | low`
  - `supersedes`: optional older ledger `id`

## Reflection Draft JSON (`ahar reflect apply --input <file>`)

```json
{
  "scope": "invariant",
  "summary": "Short 1-line takeaway",
  "cue": "Situation pattern",
  "rule": "Concrete checkable rule",
  "verdict": "helped",
  "confidence": "high",
  "files": ["src/example.ts"],
  "evidence": { "ref": "hl_...", "commit": "abc1234", "exitCode": 0 },
  "profileSection": "Invariant",
  "profileLine": "- Short rule line for HARNESS_PROFILE.md",
  "replaceLine": "- Optional old line to replace to stay <= 1500 chars"
}
```

Use `{ "noEntry": true, "reason": "No isolated reusable contrast" }` for an explicit `NO_ENTRY`.
