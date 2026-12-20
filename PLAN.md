# Kế Hoạch Thiết Kế — Standalone Global Agent Harness

> **Trạng thái:** Chờ duyệt (chưa viết code ứng dụng tại `F:\MyProject\agent-harness`).  
> **Nguồn tham khảo đã khảo sát trực tiếp từ mã nguồn gốc:**
> - `amosblomqvist/learnharness` (**AGPL-3.0** — *chỉ học kiến trúc/pattern, clean-room 100%*)
> - `deepseek-ai/deepseek-harness` (**MIT**)
> - `google-research/harness2` (**Apache-2.0**)

---

## 1. Mục tiêu & Ràng buộc cốt lõi

Xây dựng một **Standalone Global Agent Harness** độc lập hoàn toàn tại `F:\MyProject\agent-harness` (Node.js ESM ≥ 20, **0 runtime dependencies**), cài và chạy bằng **1 lệnh `npx` / `npm i -g`**, tương thích với Antigravity, Codex, Claude Code, Cursor, Windsurf, Gemini CLI — và dùng chung file dữ liệu phẳng (`.agents/HARNESS_PROFILE.md`, `.agents/harness-ledger.jsonl`) với Gemini Web / GLB nếu mở cùng repo.

**Nguyên tắc "không giẫm chân" native agent:**
- Global Agents **đã sở hữu** vòng lặp LLM, OAuth/model, file/shell tools (`read_file`, `edit_file`, `write_file`, `run_command`/`Bash`) và cơ chế subagent/compaction riêng.
- Harness **KHÔNG** bọc/hijack agent loop, **KHÔNG** đọc OAuth token hay proxy LLM, **KHÔNG** tạo MCP tool trùng với native file/shell tools, và **KHÔNG** nhồi prose dài vào always-on rules (`GEMINI.md` / `AGENTS.md` / `CLAUDE.md`).

> [!IMPORTANT]
> **Ràng buộc pháp lý clean-room:** `learnharness` mang license **AGPL-3.0**. Toàn bộ logic lấy cảm hứng từ `learnharness` (argument healing, value-debris strip, read-only evidence projection, Windows atomic rename) phải được **viết mới hoàn toàn từ ý tưởng/hợp đồng**, không copy code.

---

## 2. Khảo sát & Đối chiếu 3 Repo Gốc theo 3 Trụ Cột

### 2.1. Tổng hợp phát hiện chính từ từng repo

| Repo (License) | Vùng đã đọc trực tiếp | Pattern cốt lõi rút ra |
|---|---|---|
| **learnharness** *(AGPL-3.0, clean-room)* | `src/core/argument-heal.ts`, `src/agent/tools/heal.ts`, `src/core/value-debris.ts`, `src/core/session-evidence.ts`, `src/agent/worker-request-admission.ts`, `docs/antigravity-acp.md`, `docs/tool-content-recovery.md`, `skills/learnharness/SKILL.md` | • Heal chuỗi JSON lồng nhau (`"\"recall\""` → `"recall"`, boolean/number/null/array) trước validate; pass-through reference gốc nếu đã hợp lệ.<br>• Strip ký tự rác (`\s:."'``) **chỉ** ở phép so khớp membership/enum, tuyệt đối không đụng free text.<br>• Evidence projection read-only với tọa độ nguồn (`messageId`, `index`, `atMs`), khớp tool result theo occurrence vật lý (không bị ghi đè khi lặp ID), bỏ qua call aborted/error.<br>• Tách bạch source fact gốc vs display recovery (không sửa dữ liệu đã lưu).<br>• Antigravity `1.5.26+` mặc định load client MCP dạng **lazy** (cần `eagerMcpServers` nếu dùng ACP), Windows cần atomic rename nghiêm ngặt, ngưỡng prompt Windows quan sát ~192 KB.<br>• Pattern Skill standalone stdlib-only: từ chối schema version mới hơn thay vì đoán mò, cấm đọc file secret, coi transcript là *data*, không phải *instructions*. |
| **deepseek-harness** *(MIT)* | `packages/guard/repeat-tool-reminder/{src/index.ts,README.md}`, `packages/guard/timeout-policy/{src/index.ts,README.md}`, `docs/subsystems/spill.md`, `packages/spill/spill-policy/README.md`, `docs/subsystems/goal.md`, `docs/subsystems/agent-team.md`, `docs/subsystems/session-query.md`, `packages/session-query/session-query-sqlite/README.md`, `README.md` | • Repeat guard **advisory (không chặn cứng)**: ngưỡng `[3, 5, 8]`, deep key-sort JSON làm chain key, `exclude` (tool sổ sách không làm reset chuỗi lặp!), `restartCountAfter` (chờ polling thành công mới reset; gọi lỗi vẫn tính lặp), cắt preview arg `500` ký tự để tránh phình context trong loop, reset khi có user message mới.<br>• Timeout hợp tác theo `AbortSignal` per-tool, scoped error code (`TOOL_TIMEOUT`) tránh nhầm deadline ngoài/trong, khôi phục signal cũ trong `finally`.<br>• Spill: `open('wx', 0o600)` chống symlink trong dir `0700`, giữ head/tail 50/50 trong budget, trả `SpillLocator` + `retrievalHint` + byte count, best-effort (ghi lỗi thì giữ inline gốc), bỏ qua `read` tránh vòng lặp spill.<br>• Session query: derived index tách biệt khỏi source store, `openAt: first-search`, quote query thành literal data (không eval FTS syntax), cursor gắn generation (`STALE_CURSOR`), fallback scan literal khi tokenizer `unicode61` hụt substring, `readEvent` cửa sổ ngữ cảnh hẹp.<br>• Goal CAS (`id`, `revision`, `blockedReason.code` kebab-case) & Team task DAG (`writeScopes` chỉ là cảnh báo overlap *advisory*, không khóa cứng).<br>• UX `npx @deepseek-ai/dsh ...` rất gọn. |
| **harness2** *(Apache-2.0)* | `README.md`, `harness2/core/{spec.py,tree.py,library.py,prompts.py,ledger.py,report.py,context.py,recursion.py}`, `harness2/substrate/{base.py,codex.py,opencode.py}` | • Khung 8 thành phần (`c1..c8`) phân tầng theo chi phí context: **Skill → Script → Subagent → Hook → Always-on text** (always-on cạnh tranh trực tiếp với output budget; Codex lặng lẽ cắt `AGENTS.md` ở 32.768 byte nên họ siết cap `8.000`).<br>• Skill không được nêu trigger trong always-on text = **dead weight** (validate + `autotrigger`).<br>• Tách rạch ròi **`INV` (cách làm: tool/verify/script/hook)** vs **`DOM` (kiến thức miền)** và **workspace fact** (ghi rõ *"in this workspace..."*) vs **procedure** (tái sử dụng được).<br>• Không bao giờ đổi *shape* deliverable mà người dùng yêu cầu.<br>• Reflection dựa trên bằng chứng: bắt buộc đủ `{cue, lesson, evidence}` (+ `confidence`), thiếu thì **`NO_ENTRY`**; verdict gồm `helped | hurt | no observed effect | confounded` (ưu tiên `confounded` khi đổi nhiều thứ cùng lúc). **`KEEP_BASE`** là kết quả hợp lệ.<br>• `EVIDENCE_BOUNDARY`: trajectory/artifact chỉ là *data*, cấm thực thi.<br>• `ledger.py` check trùng label trước khi check tổng số; `report.py` loại dòng ungraded khỏi mẫu số, cảnh báo fallback/keep-base/noise floor. |

---

### 2.2. Bảng lọc **Keep / Adapt / Drop** cho Standalone Global Agent

| Hạng mục | Nguồn gốc | Quyết định | Lý do & Cách biến tấu cho Global Agent |
|---|---|---|---|
| **Argument Heal + Debris Strip + Field-named Schema Error** | `learnharness` | **ADAPT** | Không can thiệp native tools của IDE. Áp dụng tại biên **CLI (`log`, `reflect`, `--json`)** và biên **optional Micro-MCP `tools/call`**. Giữ nguyên free text; chỉ heal kiểu/enum/tag và báo rõ tên `field` + giá trị hợp lệ. |
| **Repeat-Tool Loop Guard (`3/5/8`, `exclude`, `restartCountAfter`)** | `deepseek-harness` | **ADAPT** | Không có middleware plugin thống nhất trên mọi IDE. Triển khai 2 đường nhẹ: (1) **Hook adapter** cho Claude Code / Codex (`PostToolUse` + `UserPromptSubmit`), (2) **CLI wrapper** `ah run` cho lệnh shell lặp. Advisory, không block cứng. |
| **Cooperative Timeout (`AbortSignal` + scoped code)** | `deepseek-harness` | **ADAPT** | Chỉ bọc trong `ah run --timeout <ms>` (kèm kill process tree best-effort trên Win/POSIX) và các handler của Micro-MCP. Không áp blanket timeout lên tool native. |
| **Spill Locator (`wx` `0600`, head/tail 50/50, skip `read`)** | `deepseek-harness` | **KEEP / ADAPT** | Rất hợp cho Global Agent qua `ah run --max-inline-chars` & Micro-MCP response cap. Lưu file vào `.agents/spills/` (gitignored, có `gc`) + trả hướng dẫn agent dùng **native `read_file` / grep** của chính nó để đọc phần bị ẩn! |
| **Verify Deterministic Runner** | `harness2` + `deepseek-harness` | **KEEP** | `ah verify [--record]` chạy check xác định (từ `.agents/harness.json` hoặc auto-detect `package.json`/pytest/cargo/go) + spill + ghi kết quả exitCode thật vào ledger. |
| **Read-only Multi-source History Query** | `learnharness` + `deepseek-harness` | **ADAPT** | Thay vì index SQLite FTS5 nặng (yêu cầu Node ≥ 22.5 experimental warning), mặc định **streaming JSONL + `git log` + verify logs** chạy thuần trên Node ≥ 20 (< 150 ms). Transcript ngoài chỉ đọc khi **user opt-in** rõ path (không tự lục home dir). |
| **Append-only Ledger + Evidence Ref + Secret Check** | 3 repo | **KEEP** | `.agents/harness-ledger.jsonl` (v1, phẳng, UTF-8 LF, atomic rewrite khi compact), trường `scope: invariant\|domain\|workspace`, `evidence` gắn commit/id/file/exitCode, chặn/cảnh báo secret trước khi ghi. |
| **Advisory `writeScopes` Overlap Warning** | `deepseek-harness` (`agent-team`) | **ADAPT (Tiny)** | Ghi nhận `kind: "handoff"` kèm danh sách `files[]` trong ledger; `ah status` cảnh báo trùng file giữa các session/agent. **Không** làm lock daemon hay mailbox. |
| **Bounded Profile (≤ 1.500 ký tự) + Trigger Lines + `INV`/`DOM`** | `harness2` | **KEEP** | `.agents/HARNESS_PROFILE.md` bị khóa cứng ≤ 1.500 ký tự (chặt hơn cap 8.000 của Codex vì đây chỉ là lớp hồ sơ phụ). Validate trigger cho skill/script và cảnh báo nếu thêm dòng mới mà chưa cắt dòng cũ. |
| **Evidence-Backed Reflection (`cue/lesson/evidence`, `confounded`, `NO_ENTRY`)** | `harness2` | **ADAPT** | **Zero API key!** CLI `ah reflect collect` gom evidence bundle an toàn (`EVIDENCE_BOUNDARY`); **host agent** tự suy luận; CLI `ah reflect apply` kiểm chứng bằng chứng thật, chặn `confounded` auto-promote vào profile, và ép dry-run/diff. |
| **Substrate Registry + `npx` 1-lệnh Installer** | `harness2` + `deepseek-harness` | **KEEP** | Bảng khai báo `SurfaceSpec` gọn cho 6 agent (`antigravity`, `codex`, `claude`, `cursor`, `windsurf`, `gemini`) — không if/else rải rác. |
| **ACP Frontend / Loop Hijacking / Raw Proxy** | `learnharness` | **DROP** | Vi phạm nguyên tắc standalone; Global Agent tự sở hữu loop và OAuth. |
| **Display-only LaTeX/Math Recovery** | `learnharness` | **DROP** | Đặc thù app gia sư/UI, không thuộc CLI harness lập trình tổng quát. |
| **Worker Request Admission Semaphore (`worker-request-admission.ts`)** | `learnharness` | **DROP** | Chỉ cần khi host tự điều phối nhiều LLM stream song song; không cần trong CLI không gọi LLM. *(Ghi chú: chỉ cân nhắc semaphore nhẹ nếu sau này làm batch runner.)* |
| **Full `Propose–Probe–Compose` Benchmark Sweep (`R=4k`, `P=3k`)** | `harness2` | **DROP** | Tốn 7× chi phí rollout LLM, cần Docker/Pandoc/Vertex. Chỉ kế thừa tư duy *đánh giá & báo cáo trung thực* (`report.py` noise floor / keep-base). |
| **Full Goal Service & Agent Team Mailbox/DAG Runtime** | `deepseek-harness` | **DROP** | Trùng với TODO/subagent native của Antigravity, Claude Code, Codex. |
| **Always-on SQLite FTS5 Daemon & Multi-package Cordis Monorepo** | `deepseek-harness` | **DROP** | Quá nặng cho gói CLI `npx` gọn nhẹ. Chỉ để ngỏ optional adapter sau nếu ledger thực sự > 20 MB. |

---

## 3. Quyết định Kiến trúc: Global Skill vs Lifecycle Hooks vs Micro-MCP

Thay vì chọn nhị phân Skill *hoặc* MCP, dùng kiến trúc **3 lớp xếp tầng theo khả năng của từng agent**:

```mermaid
flowchart TB
    subgraph Agents["Global Agents (sở hữu loop & native tools)"]
        AG["Antigravity"]
        CC["Claude Code"]
        CX["Codex CLI"]
        CU["Cursor / Windsurf / Gemini CLI"]
    end

    subgraph L1["Lớp 1 — MẶC ĐỊNH (0 tool trùng, ~70-160 tokens idle)"]
        PTR["Pointer block ≤ 350 chars\n(chỉ khi opt-in chèn marker)"]
        SKL["Global Skill: SKILL.md\n(on-demand, ≤ 4 KB)"]
    end

    subgraph L2["Lớp 2 — TUỲ CHỌN HOOKS (trong tool loop)"]
        HK["agent-harness guard hook\n(Claude Code / Codex PostToolUse)"]
    end

    subgraph L3["Lớp 3 — TUỲ CHỌN MICRO-MCP (--stdio, mặc định OFF)"]
        MCP["4 tool KHÔNG trùng native:\n• harness_profile_read\n• harness_ledger_append\n• harness_history_query\n• harness_reflect_collect"]
    end

    subgraph Core["CLI & Core Engine (Node.js ESM ≥ 20, 0 runtime deps)"]
        CLI["npx <pkg> / binary CLI"]
        STATE[".agents/HARNESS_PROFILE.md (≤ 1.500 chars)\n.agents/harness-ledger.jsonl (v1)\n.agents/spills/ (gitignored)\n.agents/.cache/ (ephemeral)"]
    end

    AG & CC & CX & CU --> L1
    CC & CX -. "--with-hooks" .-> L2
    AG & CC & CX & CU -. "setup-mcp (opt-in)" .-> L3
    L1 --> CLI
    L2 --> CLI
    L3 --> CLI
    CLI --> STATE
```

### So sánh nhanh để giữ mặc định đúng

| Cơ chế | Chi phí context lúc rảnh | Enforce trong loop | Hoạt động xuyên IDE | Rủi ro | Quyết định |
|---|---|---|---|---|---|
| **Global Skill + CLI** | **~70 tokens** (chỉ `name` + `description`) | Không (dựa vào trigger line ngắn) | Có (100% — cả GLB/Web đọc chung file) | Agent đôi khi quên gọi nếu thiếu trigger | **MẶC ĐỊNH BẬT** |
| **Lifecycle Hooks** (`PostToolUse` / `UserPromptSubmit`) | **0 tokens** (chỉ inject nhắc khi lặp 3/5/8) | **Có** (prose bỏ qua được, hook thì không) | Chỉ Claude Code & Codex | Chậm nếu gọi qua `npx` lạnh (phải dùng `node <abs-path>`) | **TUỲ CHỌN (`--with-hooks`)** |
| **Micro-MCP (`--stdio`)** | **~350–400 tokens** (4 tool schema) | Chỉ trên 4 tool riêng (heal/timeout/spill) | Có (nhưng Antigravity 1.5.26+ mặc định lazy-load MCP) | Dễ trùng chức năng nếu tham thêm tool | **OPT-IN ONLY (`setup-mcp`)** |

**Micro-MCP tuyệt đối chỉ giữ đúng 4 tool không trùng native:**
1. `harness_profile_read` — trả `.agents/HARNESS_PROFILE.md` + trạng thái `charsUsed/1500`.
2. `harness_ledger_append` — ghi entry vào `.agents/harness-ledger.jsonl` (qua **Heal + Debris Strip + Field-named Error + Secret Check**).
3. `harness_history_query` — truy vấn đa nguồn bounded (`ledger`, `git`, `verify`, opt-in transcript) có `truncated` + `coverage` + `SpillLocator` nếu vượt cap.
4. `harness_reflect_collect` — trả evidence bundle JSON (data-only) để host agent tự rút bài học.

*(Không có `read_file`, `edit_file`, `write_file`, `search`, hay `bash` trong Micro-MCP.)*

---

## 4. Kiến trúc Thư mục (`F:\MyProject\agent-harness`)

Giữ phẳng, dễ đọc, TypeScript compile sang `dist/` (Node.js ESM ≥ 20, **0 runtime dependencies**, chỉ dùng devDeps: `typescript`, `@types/node`, test bằng `node:test` có sẵn):

```text
agent-harness/
├── package.json                  # "type": "module", engines: >=20, bin: { agent-harness, ... }, 0 deps
├── tsconfig.json
├── README.md
├── LICENSE                       # MIT (hoặc Apache-2.0 — xem mục 9)
├── NOTICE.md                     # Ghi nhận nguồn tham khảo & ranh giới clean-room với learnharness
├── assets/
│   └── skills/
│       └── agent-harness/
│           ├── SKILL.md          # Global Skill (≤ 4.000 chars, data-not-instructions)
│           └── references/
│               └── schema.md     # Đặc tả ngắn ledger v1 & profile template (nạp on-demand)
├── src/
│   ├── cli/
│   │   ├── index.ts              # Router dùng node:util parseArgs (không kéo commander/yargs)
│   │   └── commands/
│   │       ├── init.ts           # --project / --global / --agents / --with-hooks / --dry-run
│   │       ├── setup-mcp.ts      # Opt-in MCP config writer (--print, .bak backup, Win32-safe)
│   │       ├── doctor.ts         # Kiểm tra Node, profile cap, JSONL integrity, hooks/MCP latency
│   │       ├── status.ts         # Tổng quan gọn: profile %, open errors, file overlap, last verify
│   │       ├── run.ts            # Spill + cooperative timeout + repeat hint + optional verify/record
│   │       ├── verify.ts         # Chạy check xác định (.agents/harness.json hoặc auto-detect)
│   │       ├── log.ts            # Append entry vào ledger (heal + secret check)
│   │       ├── history.ts        # Multi-source query + `history show <id> --context N`
│   │       ├── profile.ts        # show / check (cap 1.500 chars + trigger lint)
│   │       ├── reflect.ts        # collect / apply (--promote --dry-run)
│   │       ├── guard.ts          # `guard hook --agent claude|codex` (stdin/stdout JSON)
│   │       ├── mcp.ts            # Chạy stdio Micro-MCP server
│   │       └── gc.ts             # Dọn `.agents/spills/` và `.agents/.cache/` quá hạn
│   ├── core/
│   │   ├── types.ts              # Contracts cho LedgerEntry v1, Profile, SpillRef, QueryPage, ReflectDraft
│   │   ├── paths.ts              # Normalize repo-relative path, chặn `..`, atomic write an toàn Windows
│   │   ├── redact.ts             # Phát hiện/cảnh báo secret (API key, Bearer, PEM) trước khi ghi
│   │   ├── heal.ts               # Clean-room: JSON-string heal, membership debris strip, field-named errors
│   │   ├── timeout.ts            # Cooperative AbortSignal + scoped HARNESS_TIMEOUT + kill tree Win/POSIX
│   │   ├── spill.ts              # open('wx', 0o600), head/tail 50/50, retrievalHint, best-effort fallback
│   │   ├── guard.ts              # Canonical deep key-sort, repeat chain [3,5,8], exclude/restartCountAfter
│   │   ├── ledger.ts             # JSONL append/read/validate + advisory file overlap check
│   │   ├── history.ts            # Reader đa nguồn (ledger + git log + verify + opt-in transcript)
│   │   ├── profile.ts            # Parse/validate HARNESS_PROFILE.md (≤ 1.500 chars, INV/DOM, triggers)
│   │   ├── reflect.ts            # Evidence collector + grounded-lesson validator + safe diff generator
│   │   └── verify.ts             # Detect & execute deterministic checks (không shell injection)
│   ├── adapters/
│   │   ├── registry.ts           # SurfaceSpec của 6 agent (paths skill, rule file, hook file, cap)
│   │   ├── skill-installer.ts    # Cài idempotent SKILL.md + chèn/cập nhật marker block (backup + dry-run)
│   │   ├── hooks.ts              # Validate & patch JSON hook cho Claude Code / Codex
│   │   └── mcp-config.ts         # Patch mcp_config.json / .mcp.json (prefer node <abs-path> trên Win32)
│   └── mcp/
│       └── server.ts             # JSON-RPC 2.0 stdio server tối giản (4 tools, heal/timeout/spill tích hợp)
└── test/
    ├── fixtures/                 # Payload lỗi JSON, chuỗi repeat, log 2MB, secret mẫu, JSONL hỏng dòng
    ├── unit/                     # node:test cho từng module core
    ├── integration/              # init/dry-run/doctor/guard hook/mcp stdio/Win32 atomic write
    └── bench/                    # Script đo token reduction, latency, reflection precision (0 API key)
```

---

## 5. Thiết kế Giao diện CLI (`npx`) & Tương thích 6 Agent

### 5.1. Bảng lệnh CLI đầy đủ nhưng tối giản

```bash
# Cài đặt 1 bước (mặc định dry-run preview rõ thay đổi trước khi ghi nếu thiếu --yes)
npx <pkg> init --global --agents antigravity,codex,claude,cursor
npx <pkg> init --project [--with-hooks] [--with-pointer] [--dry-run] [--yes]
npx <pkg> setup-mcp --agents antigravity,claude,codex [--print] [--dry-run]

# Chẩn đoán & Quan sát
npx <pkg> doctor
npx <pkg> status
npx <pkg> profile check

# Trụ cột 1 — Boundary Hygiene / Spill / Timeout / Verify
npx <pkg> run [--timeout 60000] [--max-inline-chars 16000] [--record] -- npm test
npx <pkg> verify [--record]
npx <pkg> guard hook --agent claude|codex
npx <pkg> gc [--days 14]

# Trụ cột 2 — History Ledger & Coordination
npx <pkg> log --kind fix --scope workspace --summary "Fix Win32 rename EPERM" --files src/core/paths.ts --evidence "commit:abc1234"
npx <pkg> history --query "EPERM" --sources ledger,git,verify --limit 15 --max-chars 4000 [--json]
npx <pkg> history show <id> --context 2

# Trụ cột 3 — Reflection có bằng chứng
npx <pkg> reflect collect [--since 7d] [--out .agents/.cache/reflect.json]
npx <pkg> reflect apply --input draft.json [--promote] [--dry-run]

# Tuỳ chọn Micro-MCP (off by default)
npx <pkg> mcp
```

### 5.2. Bản đồ cài đặt Global Skill / Pointer / Hooks / MCP

| Agent | Global Skill Path | Rule Pointer (opt-in, ≤ 350 chars) | Hook tự động (`--with-hooks`) | Ghi chú Windows / đặc thù |
|---|---|---|---|---|
| **Antigravity** | `~/.gemini/config/skills/agent-harness/SKILL.md` | `~/.gemini/config/GEMINI.md` (chỉ trong marker) | Chưa có CLI hook chuẩn → dùng `ah run` + Skill | `setup-mcp` trỏ `~/.gemini/config/mcp_config.json`; lưu ý 1.5.26+ có thể lazy-load MCP |
| **Codex CLI** | `~/.codex/skills/agent-harness/SKILL.md` (project: `.agents/skills/`) | `AGENTS.md` | `.codex/hooks.json` (`PostToolUse`, `UserPromptSubmit`) | Cap `AGENTS.md` cứng 32 KB → luôn giữ pointer ≤ 350 chars |
| **Claude Code** | `~/.claude/skills/agent-harness/SKILL.md` | `CLAUDE.md` | `.claude/settings.json` (`PostToolUse`, `UserPromptSubmit`) | Kiểm tra `hooks` schema PascalCase trước khi ghi |
| **Cursor** | `.cursor/rules/agent-harness.mdc` (on-demand glob/description) | `.cursor/rules/` | Dùng `ah run` + Skill | Không sửa `.cursorrules` cũ nếu user không chọn |
| **Windsurf** | `.windsurf/rules/agent-harness.md` | `.windsurf/rules/` | Dùng `ah run` + Skill | Giữ trigger line 1 câu |
| **Gemini CLI** | `~/.gemini/skills/agent-harness/SKILL.md` (hoặc project `GEMINI.md` marker) | `GEMINI.md` | Dùng `ah run` + Skill | Có thể kiểm tra dir tồn tại trước khi cài |

> [!TIP]
> **Tối ưu tốc độ Windows cho Hook & MCP:** Khi user cài global (`npm i -g`), `setup-mcp` và `--with-hooks` sẽ ghi đường dẫn tuyệt đối **`node <dist>/cli/index.js ...`** (startup ~60–100 ms) thay vì `npx` (chậm 1,5–3s mỗi tool call và hay vướng `cmd /c` trên Windows).

---

## 6. Đặc tả Dữ liệu Gọn & Chia sẻ được (tương thích Gemini Web / GLB)

### 6.1. `.agents/HARNESS_PROFILE.md` (giới hạn cứng **1.500 ký tự**)
4 mục ngắn cố định:
- `## Workspace` — lệnh build/test/lint đã xác minh + đường dẫn chính (*workspace facts*, không đoán mò).
- `## Invariant` — quy tắc thao tác xuyên task (ví dụ: thứ tự verify, bẫy Windows CRLF/rename).
- `## Domain` — bất biến riêng của dự án/nghiệp vụ.
- `## Triggers` — các dòng 1 câu trỏ tới skill/script (ngăn dead weight).

### 6.2. `.agents/harness-ledger.jsonl` (`v: 1`, 1 JSON/dòng, append-only)
```json
{
  "v": 1,
  "id": "hl_m4x9k2_a1b2",
  "ts": "2026-12-20T11:00:00.000Z",
  "kind": "lesson",
  "agent": "antigravity",
  "scope": "invariant",
  "status": "verified",
  "summary": "Trên Windows, rename ghi đè file đang mở bị EPERM — retry ngắn có backoff thay vì ghi đè in-place",
  "tags": ["windows", "fs"],
  "files": ["src/core/paths.ts"],
  "evidence": { "ref": "hl_m4x9j0_7c8d", "commit": "a1b2c3d", "cmd": "npm test", "exitCode": 0 },
  "lesson": {
    "cue": "Ghi cập nhật nguyên tử file config/ledger trên Windows",
    "rule": "Ghi ra file .tmp cùng thư mục rồi rename kèm backoff ngắn; không fallback ghi đè in-place với file cấu trúc",
    "verdict": "helped",
    "confidence": "high"
  }
}
```
**Ràng buộc tự động của `reflect apply`:**
- Thiếu bất kỳ trường nào trong `{cue, rule, evidence}` → **từ chối** (hoặc chấp nhận `NO_ENTRY`).
- `evidence` không trỏ tới ledger `id` / commit SHA / file tồn tại thật → **từ chối** (chống bài học bịa).
- `verdict: "confounded"` hoặc `"no_effect"` → vẫn ghi được vào ledger để lưu dấu vết, nhưng **chặn** promote vào `HARNESS_PROFILE.md`.
- Promote làm `HARNESS_PROFILE.md > 1.500` ký tự → **từ chối** và trả đúng số ký tự thừa để agent cắt bớt mục cũ (luật cân bằng ngân sách của `harness2`).

---

## 7. Lộ trình Triển khai theo Phase

| Phase | Phạm vi chính | Sản phẩm bàn giao | Tiêu chí thoát (Exit Gate) |
|---|---|---|---|
| **Phase 0** *(~0.5 ngày)* | Skeleton & Core an toàn | `package.json`, `tsconfig.json`, `NOTICE.md`, `LICENSE`, `types.ts`, `paths.ts` (escape guard + Win32 atomic write), `redact.ts` | `tsc` xanh, unit test `paths` (chặn `../`, path Windows, atomic rename) & `redact` pass. |
| **Phase 1** *(~1.5 ngày)* | **Trụ cột 3 core** + Global Skill + `npx init` | `profile.ts`, `ledger.ts`, `adapters/registry.ts`, `skill-installer.ts`, `SKILL.md`, CLI: `init`, `doctor`, `status`, `profile`, `log` | `init --project` và `--global` idempotent (chạy 2 lần diff rỗng), `--dry-run` không ghi đĩa, profile vượt 1.500 ký tự bị reject rõ ràng. *(Dùng được ngay!)* |
| **Phase 2** *(~1.5 ngày)* | **Trụ cột 1** (Hygiene, Spill, Guard, Verify) | `heal.ts`, `timeout.ts`, `spill.ts`, `guard.ts`, `hooks.ts`, `verify.ts`, CLI: `run`, `verify`, `guard hook`, `gc` | Heal pass 100% corpus lỗi JSON-string & 0% sửa nhầm free text; guard bắn đúng `[3,5,8]` kể cả khi xen `todo_write`; spill `wx 0600` + head/tail + degrade an toàn khi ghi lỗi; timeout kill sạch trên Windows. |
| **Phase 3** *(~1.5 ngày)* | **Trụ cột 2** (`history` đa nguồn, handoff) + `reflect` | `history.ts` (ledger + git + verify + opt-in transcript), `reflect.ts` (`collect`/`apply`/`--promote`), CLI: `history`, `reflect` | Query JSONL 10.000 dòng < 150 ms, truncation flags chính xác, bỏ qua dòng hỏng có đếm `corruptLines`; `reflect apply` chặn 100% bài học không bằng chứng & chặn `confounded` promote. |
| **Phase 4** *(~1 ngày)* | **Optional Micro-MCP** + Benchmark Suite | `mcp/server.ts` (4 tool), `mcp-config.ts`, CLI: `setup-mcp`, `mcp`, `test/bench/*`, `README.md` | MCP handshake + `tools/list` (đúng 4 tool) + `tools/call` có heal/timeout/spill qua test stdio E2E; chạy xong benchmark suite mục 8 trước khi publish npm. |

---

## 8. Kế hoạch Kiểm thử & Đo Hiệu năng / Token

### 8.1. Ngân sách tĩnh (chặn hồi quy trong test CI)
| Chỉ số | Mục tiêu cứng |
|---|---|
| Global Skill advertised metadata (`name` + `description`) | **≤ 280 chars (~70 tokens)** |
| Always-on pointer block (tuỳ chọn) | **≤ 350 chars (~90 tokens)** |
| `.agents/HARNESS_PROFILE.md` | **≤ 1.500 chars (~375–450 tokens)** |
| Body `SKILL.md` (chỉ nạp khi kích hoạt) | **≤ 4.000 chars (~1.000 tokens)** |
| Micro-MCP 4 tool schemas (chỉ khi opt-in) | **≤ 1.600 chars (~400 tokens)** |
| Runtime dependencies | **0** |
| Thời gian chạy `guard hook` (p95) | **< 30 ms** (khi gọi qua `node <dist>`) |
| Thời gian `history` trên 10.000 dòng ledger + git log | **< 150 ms** |

### 8.2. Benchmark tự động (0 API key — `test/bench/`)
1. **Argument Heal & Debris Strip:** replay ≥ 20 payload kiểu lỗi thực tế (`"\"recall\""`, `"true"`, `"null"`, `"42"`, `"[1,2]"`, `":value"`) → tỷ lệ heal ≥ 90%, **0%** biến dạng free text.
2. **Loop Guard:** replay chuỗi lặp có xen tool `exclude` (`todo_write`) và tool `restartCountAfter` (`wait_agent` thành công vs lỗi) → kích hoạt **chính xác** ở 3/5/8, 0 cảnh báo giả khi polling hợp lệ.
3. **Spill Token Savings:** chạy qua `ah run --max-inline-chars 16000` với log 100 KB–2 MB → mục tiêu **giảm ≥ 85–95% tokens inline**, file spill giữ nguyên 100% byte gốc, head/tail giữ lại dòng lỗi cuối.
4. **History Query Token Savings:** so sánh nạp raw ledger + git log 100 commits vs `ah history --max-chars 4000` → mục tiêu **giảm ≥ 80% tokens**, **100%** hit giữ nguyên `evidence` ID/commit hợp lệ.
5. **Reflection Precision:** bộ draft trộn (chuẩn / thiếu evidence / SHA bịa / `confounded` / vượt 1.500 chars) → **0%** lọt bài học bịa, **0%** `confounded` tự promote vào profile.

### 8.3. A/B Smoke Eval thực tế (sau Phase 4, học từ `harness2/core/report.py`)
Chạy thử **5–10 task lập trình thực** (không kết luận từ 1 task đơn lẻ — ghi nhận noise floor) với Antigravity/Codex ở 2 chế độ *Off* vs *On*, theo dõi:
- Tổng số lượt tool call & ước lượng tokens/task.
- Số lần lặp cùng 1 lệnh thất bại liên tiếp (≥ 3 lần).
- Tỷ lệ chạy verify thật trước khi báo hoàn tất.
- Tỷ lệ task pass ngay lần đầu + ghi nhận trung thực số ca `KEEP_BASE` / không cải thiện.

---

## 9. Các quyết định cần anh duyệt trước khi code Phase 0

1. **Tên npm package & binary alias:** Anh muốn dùng tên gì? (ví dụ `agent-harness` nếu còn trống hoặc scoped `@<user>/agent-harness`; alias ngắn đề xuất `ahar` thay vì `ah` để tránh đụng alias shell có sẵn trên máy khác).
2. **License phát hành:** **MIT** (gọn nhất, khớp `deepseek-harness`) hay **Apache-2.0** (chặt chẽ bằng sáng chế hơn, khớp `harness2`)?
3. **Vị trí lưu file spill mặc định:** `.agents/spills/` trong repo (tự thêm `.gitignore`, dễ dùng chung khi upload/GLB) **hay** cache ngoài repo (`%LOCALAPPDATA%\agent-harness\spills\` / `~/.cache/agent-harness/spills/`) để repo tuyệt đối sạch?
4. **Micro-MCP mặc định:** Đồng ý giữ **OFF by default** (chỉ cài qua `setup-mcp`) và mặc định dùng **Global Skill + CLI** (+ optional Hooks cho Claude/Codex)?
5. **Bắt đầu ngay sau khi duyệt:** Triển khai tuần tự Phase 0 → Phase 1 trước để có bản `init` + `SKILL.md` + `HARNESS_PROFILE.md` + `ledger` chạy thử được ngay, hay anh muốn lưu bản plan này thành `PLAN.md` trong repo rồi làm?
