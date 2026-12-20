# Agent Harness — Standalone Global Agent Harness Brief

## Mục tiêu dự án
Xây dựng một **Standalone Global Agent Harness** hoàn toàn độc lập tại `F:\MyProject\agent-harness` (không phụ thuộc vào GLB), nhẹ, thực dụng, dễ cài và chạy trên mọi máy bằng **1 lệnh `npx` / `npm i -g`** (Node.js ESM ≥ 20).

Mục tiêu tương thích **Global Agents** (dùng cho mọi dự án trên máy):
- Antigravity (Global Skill / Rule & tuỳ chọn Micro-MCP)
- Codex, Claude Code, Cursor, Windsurf, Gemini CLI
- Và có thể dùng chung file profile/ledger nếu dự án đó cũng mở qua Gemini Web / GLB.

## 3 Nguồn tham khảo GitHub (tự khảo sát & đối chiếu từ gốc)
Agent cần **tự đi thu thập và đối chiếu trực tiếp** các pattern/protocol từ 3 repo gốc dưới đây để chọn lọc đúng những gì tương thích với **Global Agent** (không copy kiểu custom riêng cho GLB):

1. **`https://github.com/amosblomqvist/learnharness`**
   - *License:* **AGPL-3.0** — **chỉ tham khảo kiến trúc, giao thức và ý tưởng; tự viết mới hoàn toàn (clean-room)**, không copy code.
   - *Gợi ý vùng cần xem:* `src/core/argument-heal.ts`, `src/core/session-evidence.ts`, `docs/antigravity-acp.md`, `src/agent/worker-request-admission.ts`, `docs/tool-content-recovery.md`.
2. **`https://github.com/deepseek-ai/deepseek-harness`**
   - *License:* **MIT**
   - *Gợi ý vùng cần xem:* `packages/guard/repeat-tool-reminder`, `packages/guard/timeout-policy`, `docs/subsystems/spill.md`, `docs/subsystems/goal.md`, `docs/subsystems/agent-team.md`, `packages/session-query/`.
3. **`https://github.com/google-research/harness2`**
   - *License:* **Apache-2.0**
   - *Gợi ý vùng cần xem:* Khung 8 thành phần harness (`README.md`, `harness2/core/spec.py`), phân tách `invariant` vs `domain` edits, `harness2/core/ledger.py`, `report.py`, và substrate abstraction (`harness2/substrate/`).

## 3 Trụ cột định hướng (cần đối chiếu lại cho Global Agent)
1. **Trụ cột 1 — Boundary Hygiene & Verify/Spill:** Argument Healing, báo lỗi schema rõ tên field, Repeat-Tool Loop Guard (3/5/8), Spill Locator — áp dụng thế nào cho hợp với Global Agent mà **không trùng lặp tool native** (`read_file`/`edit_file`/`run_command`) của Antigravity/Claude/Cursor.
2. **Trụ cột 2 — History Ledger & Coordination:** Kho lịch sử lỗi/bài học nhẹ (`.agents/harness-ledger.jsonl`) + truy vấn `history` đọc đa nguồn (git log, kết quả verify/test, transcript/audit) tiết kiệm token.
3. **Trụ cột 3 — Bounded Project Profile & Reflection + `npx` Global Setup:** `.agents/HARNESS_PROFILE.md` (≤ 1.500 ký tự) + CLI `reflect` rút bài học có bằng chứng + lệnh `npx <repo> init` / `setup-mcp` cài gọn trong 1 bước.

## Yêu cầu bước đầu tiên
- **Chưa viết code ứng dụng vội.**
- Tự khảo sát 3 repo GitHub trên, đối chiếu rõ **điểm nào phù hợp cho Global Agent**, **điểm nào chỉ hợp MCP/Web và cần bỏ hoặc biến tấu**, rồi trình bày **bản Planning chi tiết, thực dụng theo từng Phase** (kèm kiến trúc thư mục, CLI `npx`, cấu trúc Global Skill / Micro-MCP và kế hoạch kiểm thử) để người dùng duyệt trước khi triển khai.
