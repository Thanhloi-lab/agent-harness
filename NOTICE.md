# Third-Party Inspirations & Clean-Room Attribution

`agent-harness` is a standalone, clean-room Node.js ESM implementation with zero runtime dependencies.
Its architectural design was informed by studying the public design concepts and protocols of three upstream open-source projects:

1. **amosblomqvist/learnharness** (AGPL-3.0)
   - *Clean-room notice:* No source code was copied or derived from `learnharness`. Only high-level architectural lessons were studied: boundary coercion of double-encoded tool arguments, membership-only syntax debris trimming, read-only evidence projection with explicit source references, strict Windows atomic rename discipline, and read-only skill boundaries.

2. **deepseek-ai/deepseek-harness** (MIT)
   - Inspired the advisory repeat-tool reminder chain (`[3, 5, 8]`, transparent `exclude` tools, `restartCountAfter` semantics), cooperative `AbortSignal` timeout error scoping, owner-only `wx` spill storage with head/tail preview and retrieval hints, literal-data query semantics with bounded excerpts/cursors, and advisory file-scope overlap warnings.

3. **google-research/harness2** (Apache-2.0)
   - Inspired the always-on vs on-demand context budget hierarchy (Skill → Script → Hook → Always-on text), strict always-on character caps, mandatory skill trigger-line validation, `invariant` vs `domain` vs `workspace` separation, evidence-backed reflection tuples (`cue` / `rule` / `evidence` / `verdict` / `confidence`, `confounded` gating, `NO_ENTRY` / `KEEP_BASE`), substrate surface specs, and honest evaluation reporting.
