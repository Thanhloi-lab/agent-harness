import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadHarnessConfig } from "./config.js";
import { readLedger } from "./ledger.js";
import { isSensitiveFilePath, redactSecrets } from "./redact.js";
import { resolveSpillRoot } from "./verify.js";
import {
  DEFAULT_HISTORY_LIMIT,
  DEFAULT_HISTORY_MAX_CHARS,
  MAX_HISTORY_LIMIT,
  type HistoryCoverage,
  type HistoryHit,
  type HistoryResult,
  type HistorySource,
  type LedgerEntry,
} from "./types.js";

export interface HistoryQueryOptions {
  projectRoot: string;
  query?: string;
  sources?: HistorySource[];
  kind?: string;
  scope?: string;
  agent?: string;
  file?: string;
  since?: string;
  limit?: number;
  maxChars?: number;
  snippetChars?: number;
  cursor?: string;
  transcripts?: string[];
  gitMaxCommits?: number;
}

function parseSinceMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  const s = raw.trim();
  const rel = /^(\d+)([dhm])$/i.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2]!.toLowerCase();
    const mult = unit === "d" ? 86_400_000 : unit === "h" ? 3_600_000 : 60_000;
    return Date.now() - n * mult;
  }
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) {
    throw new Error(
      `Invalid --since value "${raw}". Use ISO date (e.g. 2026-12-01) or relative duration (e.g. 7d, 24h).`,
    );
  }
  return ms;
}

/**
 * Literal case-insensitive whitespace-flexible query matcher.
 * Query text is ALWAYS treated as literal data, never executable regex/FTS syntax.
 */
function buildLiteralMatcher(query?: string): {
  tokens: string[];
  phraseRegex: RegExp | null;
} {
  if (!query || !query.trim()) return { tokens: [], phraseRegex: null };
  const normalized = query.trim().replace(/\s+/g, " ");
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const phraseRegex = new RegExp(escaped.replace(/\s+/g, "\\s+"), "i");
  const tokens = normalized
    .toLowerCase()
    .split(" ")
    .filter((t) => t.length >= 2);
  return { tokens, phraseRegex };
}

function scoreMatch(
  haystack: string,
  matcher: { tokens: string[]; phraseRegex: RegExp | null },
): number {
  if (!matcher.phraseRegex) return 1;
  if (matcher.phraseRegex.test(haystack)) return 3;
  if (matcher.tokens.length > 1) {
    const low = haystack.toLowerCase();
    if (matcher.tokens.every((t) => low.includes(t))) return 2;
  }
  return 0;
}

function makeSnippet(
  text: string,
  query: string | undefined,
  maxChars: number,
): { snippet: string; truncated: boolean } {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return { snippet: clean, truncated: false };
  if (query && query.trim()) {
    const idx = clean.toLowerCase().indexOf(query.trim().toLowerCase());
    if (idx !== -1) {
      const start = Math.max(0, idx - Math.floor(maxChars / 3));
      const slice = clean.slice(start, start + maxChars);
      return {
        snippet: `${start > 0 ? "..." : ""}${slice}${start + maxChars < clean.length ? "..." : ""}`,
        truncated: true,
      };
    }
  }
  return { snippet: `${clean.slice(0, maxChars - 3)}...`, truncated: true };
}

function encodeCursor(offset: number, fingerprint: string): string {
  return Buffer.from(JSON.stringify({ o: offset, f: fingerprint }), "utf8").toString(
    "base64url",
  );
}

function decodeCursor(
  cursor: string,
  expectedFingerprint: string,
): number {
  try {
    const decoded = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { o?: unknown; f?: unknown };
    if (
      typeof decoded.o !== "number" ||
      !Number.isInteger(decoded.o) ||
      decoded.o < 0 ||
      typeof decoded.f !== "string"
    ) {
      throw new Error("invalid shape");
    }
    if (decoded.f !== expectedFingerprint) {
      throw new Error(
        "HISTORY_STALE_CURSOR: corpus or query changed since cursor was issued; retry from start",
      );
    }
    return decoded.o;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("HISTORY_STALE_CURSOR")) {
      throw err;
    }
    throw new Error(`HISTORY_INVALID_CURSOR: malformed cursor "${cursor}"`);
  }
}

interface ScoredHit {
  score: number;
  tsMs: number;
  hit: HistoryHit;
}

function collectLedgerHits(
  entries: readonly LedgerEntry[],
  opts: {
    onlyVerify: boolean;
    kind?: string;
    scope?: string;
    agent?: string;
    file?: string;
    sinceMs: number | null;
    query?: string;
    matcher: { tokens: string[]; phraseRegex: RegExp | null };
    snippetChars: number;
  },
): { hits: ScoredHit[]; truncatedExcerpts: boolean } {
  const hits: ScoredHit[] = [];
  let truncatedExcerpts = false;

  for (const e of entries) {
    if (opts.onlyVerify && e.kind !== "verify") continue;
    if (opts.kind && e.kind !== opts.kind) continue;
    if (opts.scope && e.scope !== opts.scope) continue;
    if (opts.agent && e.agent.toLowerCase() !== opts.agent.toLowerCase()) continue;
    if (
      opts.file &&
      !(e.files ?? []).some((f) =>
        f.toLowerCase().includes(opts.file!.toLowerCase()),
      )
    ) {
      continue;
    }
    const tsMs = Date.parse(e.ts) || 0;
    if (opts.sinceMs !== null && tsMs < opts.sinceMs) continue;

    const fullText = [
      e.summary,
      e.lesson ? `cue=${e.lesson.cue} rule=${e.lesson.rule} verdict=${e.lesson.verdict}` : "",
      e.tags?.join(" ") ?? "",
      e.files?.join(" ") ?? "",
      e.evidence?.cmd ?? "",
      e.evidence?.commit ?? "",
      e.evidence?.excerpt ?? "",
    ]
      .filter(Boolean)
      .join(" | ");

    const score = scoreMatch(fullText, opts.matcher);
    if (score === 0) continue;

    const sn = makeSnippet(fullText, opts.query, opts.snippetChars);
    if (sn.truncated) truncatedExcerpts = true;

    hits.push({
      score,
      tsMs,
      hit: {
        source: e.kind === "verify" && opts.onlyVerify ? "verify" : "ledger",
        id: e.id,
        ts: e.ts,
        kind: e.kind,
        scope: e.scope,
        ...(e.files ? { files: e.files } : {}),
        summary: e.summary,
        snippet: sn.snippet,
        ...(e.evidence ? { evidence: e.evidence } : {}),
      },
    });
  }

  return { hits, truncatedExcerpts };
}

function collectGitHits(
  projectRoot: string,
  opts: {
    maxCommits: number;
    file?: string;
    sinceMs: number | null;
    query?: string;
    matcher: { tokens: string[]; phraseRegex: RegExp | null };
    snippetChars: number;
  },
): { hits: ScoredHit[]; truncatedExcerpts: boolean; skippedReason?: string } {
  const gitArgs = [
    "log",
    "-n",
    String(opts.maxCommits),
    "--date=iso-strict",
    "--name-only",
    "--format=<<HARNESS_GIT_REC>>%H%x1f%aI%x1f%an%x1f%s",
  ];
  if (opts.sinceMs !== null) {
    gitArgs.push(`--since=${new Date(opts.sinceMs).toISOString()}`);
  }

  let out: string;
  try {
    out = execFileSync("git", gitArgs, {
      cwd: projectRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } catch {
    return {
      hits: [],
      truncatedExcerpts: false,
      skippedReason: "git (not a git repo or no commits yet)",
    };
  }

  const hits: ScoredHit[] = [];
  let truncatedExcerpts = false;
  const blocks = out.split("<<HARNESS_GIT_REC>>").filter((b) => b.trim());

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const header = lines[0] ?? "";
    const [sha, iso, author, subject] = header.split("\x1f");
    if (!sha || !subject) continue;
    const files = lines
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean);

    if (
      opts.file &&
      !files.some((f) => f.toLowerCase().includes(opts.file!.toLowerCase()))
    ) {
      continue;
    }

    const haystack = `${sha.slice(0, 10)} ${author ?? ""} ${subject} ${files.join(" ")}`;
    const score = scoreMatch(haystack, opts.matcher);
    if (score === 0) continue;

    const sn = makeSnippet(
      `${subject}${files.length ? ` [${files.slice(0, 6).join(", ")}${files.length > 6 ? `, +${files.length - 6}` : ""}]` : ""}`,
      opts.query,
      opts.snippetChars,
    );
    if (sn.truncated) truncatedExcerpts = true;

    hits.push({
      score,
      tsMs: iso ? Date.parse(iso) || 0 : 0,
      hit: {
        source: "git",
        id: `git:${sha.slice(0, 8)}`,
        ts: iso ?? null,
        kind: "commit",
        files: files.slice(0, 10),
        summary: subject,
        snippet: sn.snippet,
        evidence: { commit: sha.slice(0, 12) },
      },
    });
  }

  return { hits, truncatedExcerpts };
}

function collectSpillVerifyHits(
  projectRoot: string,
  opts: {
    sinceMs: number | null;
    query?: string;
    matcher: { tokens: string[]; phraseRegex: RegExp | null };
    snippetChars: number;
  },
): { hits: ScoredHit[]; truncatedExcerpts: boolean } {
  const spillRoot = resolveSpillRoot(projectRoot);
  if (!fs.existsSync(spillRoot)) return { hits: [], truncatedExcerpts: false };

  const files: { abs: string; mtimeMs: number; size: number }[] = [];
  const walk = (dir: string): void => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) {
        const st = fs.statSync(p);
        files.push({ abs: p, mtimeMs: st.mtimeMs, size: st.size });
      }
    }
  };
  walk(spillRoot);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const hits: ScoredHit[] = [];
  let truncatedExcerpts = false;

  for (const f of files.slice(0, 20)) {
    if (opts.sinceMs !== null && f.mtimeMs < opts.sinceMs) continue;
    // Read only tail 2 KiB for cheap indexing without blowing memory.
    const fd = fs.openSync(f.abs, "r");
    let tail = "";
    try {
      const len = Math.min(f.size, 2048);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, Math.max(0, f.size - len));
      tail = redactSecrets(buf.toString("utf8")).text;
    } finally {
      fs.closeSync(fd);
    }

    const base = path.basename(f.abs);
    const haystack = `${base} ${tail}`;
    const score = scoreMatch(haystack, opts.matcher);
    if (score === 0) continue;

    const sn = makeSnippet(tail || base, opts.query, opts.snippetChars);
    if (sn.truncated) truncatedExcerpts = true;

    hits.push({
      score,
      tsMs: f.mtimeMs,
      hit: {
        source: "verify",
        id: `spill:${base}`,
        ts: new Date(f.mtimeMs).toISOString(),
        kind: "spill",
        summary: `Spill artifact ${base} (${f.size} bytes)`,
        snippet: sn.snippet,
        refPath: f.abs,
        evidence: { spill: f.abs },
      },
    });
  }

  return { hits, truncatedExcerpts };
}

function collectTranscriptHits(
  projectRoot: string,
  transcriptPaths: readonly string[],
  opts: {
    query?: string;
    matcher: { tokens: string[]; phraseRegex: RegExp | null };
    snippetChars: number;
  },
): { hits: ScoredHit[]; truncatedExcerpts: boolean; skipped: string[] } {
  const hits: ScoredHit[] = [];
  const skipped: string[] = [];
  let truncatedExcerpts = false;

  for (const rawPath of transcriptPaths) {
    const abs = path.resolve(projectRoot, rawPath);
    if (isSensitiveFilePath(abs)) {
      skipped.push(`transcript:${rawPath} (refused sensitive file)`);
      continue;
    }
    if (!fs.existsSync(abs)) {
      skipped.push(`transcript:${rawPath} (not found)`);
      continue;
    }
    const content = fs.readFileSync(abs, "utf8");
    const lines = content.split(/\r?\n/);
    const base = path.basename(abs);
    let matchesInFile = 0;

    for (let i = 0; i < lines.length && matchesInFile < 25; i++) {
      const ln = lines[i]!.trim();
      if (!ln) continue;
      let text = ln;
      let ts: string | null = null;
      if (ln.startsWith("{")) {
        try {
          const obj = JSON.parse(ln) as Record<string, unknown>;
          const candidate =
            obj.text ?? obj.summary ?? obj.content ?? obj.message;
          if (typeof candidate === "string") text = candidate;
          if (typeof obj.ts === "string") ts = obj.ts;
          else if (typeof obj.timestamp === "string") ts = obj.timestamp;
        } catch {
          // treat as plain line
        }
      }
      const cleanText = redactSecrets(text).text;
      const score = scoreMatch(cleanText, opts.matcher);
      if (score === 0) continue;
      matchesInFile++;

      const sn = makeSnippet(cleanText, opts.query, opts.snippetChars);
      if (sn.truncated) truncatedExcerpts = true;

      hits.push({
        score,
        tsMs: ts ? Date.parse(ts) || 0 : 0,
        hit: {
          source: "transcripts",
          id: `tr:${base}:L${i + 1}`,
          ts,
          kind: "transcript",
          summary: `${base} line ${i + 1}`,
          snippet: sn.snippet,
          refPath: `${abs}#L${i + 1}`,
        },
      });
    }
  }

  return { hits, truncatedExcerpts, skipped };
}

export function queryHistory(opts: HistoryQueryOptions): HistoryResult {
  const sources: HistorySource[] =
    opts.sources && opts.sources.length > 0
      ? opts.sources
      : ["ledger", "git", "verify"];
  const limit = Math.max(
    1,
    Math.min(opts.limit ?? DEFAULT_HISTORY_LIMIT, MAX_HISTORY_LIMIT),
  );
  const maxChars = Math.max(256, opts.maxChars ?? DEFAULT_HISTORY_MAX_CHARS);
  const snippetChars = Math.max(60, opts.snippetChars ?? 200);
  const sinceMs = parseSinceMs(opts.since);
  const matcher = buildLiteralMatcher(opts.query);

  const coverage: HistoryCoverage = {
    sourcesRead: [],
    skipped: [],
    corruptLines: 0,
    complete: true,
  };

  const all: ScoredHit[] = [];
  let truncatedExcerpts = false;

  const wantLedger = sources.includes("ledger");
  const wantVerify = sources.includes("verify");

  if (wantLedger || wantVerify) {
    const ledger = readLedger(opts.projectRoot);
    coverage.corruptLines += ledger.corruptLines.length;
    if (ledger.exists) {
      if (wantLedger) coverage.sourcesRead.push("ledger");
      const res = collectLedgerHits(ledger.entries, {
        onlyVerify: !wantLedger && wantVerify,
        kind: opts.kind,
        scope: opts.scope,
        agent: opts.agent,
        file: opts.file,
        sinceMs,
        query: opts.query,
        matcher,
        snippetChars,
      });
      all.push(...res.hits);
      if (res.truncatedExcerpts) truncatedExcerpts = true;
    } else if (wantLedger) {
      coverage.skipped.push("ledger (.agents/harness-ledger.jsonl missing)");
    }
  }

  if (wantVerify) {
    coverage.sourcesRead.push("verify");
    if (!opts.kind || opts.kind === "spill" || opts.kind === "verify") {
      const spills = collectSpillVerifyHits(opts.projectRoot, {
        sinceMs,
        query: opts.query,
        matcher,
        snippetChars,
      });
      all.push(...spills.hits);
      if (spills.truncatedExcerpts) truncatedExcerpts = true;
    }
  }

  if (sources.includes("git") && (!opts.kind || opts.kind === "commit")) {
    const git = collectGitHits(opts.projectRoot, {
      maxCommits: opts.gitMaxCommits ?? 60,
      file: opts.file,
      sinceMs,
      query: opts.query,
      matcher,
      snippetChars,
    });
    if (git.skippedReason) {
      coverage.skipped.push(git.skippedReason);
    } else {
      coverage.sourcesRead.push("git");
      all.push(...git.hits);
      if (git.truncatedExcerpts) truncatedExcerpts = true;
    }
  }

  if (sources.includes("transcripts")) {
    const cfg = loadHarnessConfig(opts.projectRoot);
    const paths = [
      ...(opts.transcripts ?? []),
      ...(cfg.transcripts ?? []),
    ];
    if (paths.length === 0) {
      coverage.skipped.push(
        "transcripts (opt-in: pass --transcript <path> or configure .agents/harness.json)",
      );
    } else {
      coverage.sourcesRead.push("transcripts");
      const tr = collectTranscriptHits(opts.projectRoot, paths, {
        query: opts.query,
        matcher,
        snippetChars,
      });
      all.push(...tr.hits);
      if (tr.truncatedExcerpts) truncatedExcerpts = true;
      coverage.skipped.push(...tr.skipped);
    }
  }

  if (coverage.skipped.length > 0 || coverage.corruptLines > 0) {
    coverage.complete = false;
  }

  // Deterministic ranking: match score desc, timestamp desc, id asc.
  all.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.tsMs !== a.tsMs) return b.tsMs - a.tsMs;
    return a.hit.id.localeCompare(b.hit.id);
  });

  const fingerprint = crypto
    .createHash("sha256")
    .update(all.map((x) => `${x.hit.source}:${x.hit.id}`).join("|"))
    .digest("hex")
    .slice(0, 12);

  const startOffset = opts.cursor ? decodeCursor(opts.cursor, fingerprint) : 0;
  const pageHits: HistoryHit[] = [];
  let usedChars = 0;
  let truncatedByBytes = false;
  let nextOffset = startOffset;

  for (let i = startOffset; i < all.length && pageHits.length < limit; i++) {
    const candidate = all[i]!.hit;
    const cost = JSON.stringify(candidate).length + 2;
    if (pageHits.length > 0 && usedChars + cost > maxChars) {
      truncatedByBytes = true;
      break;
    }
    pageHits.push(candidate);
    usedChars += cost;
    nextOffset = i + 1;
  }

  const hasMore = nextOffset < all.length;

  return {
    hits: pageHits,
    truncated: {
      hits: hasMore && !truncatedByBytes,
      excerpts: truncatedExcerpts,
      bytes: truncatedByBytes,
    },
    coverage,
    ...(hasMore ? { nextCursor: encodeCursor(nextOffset, fingerprint) } : {}),
  };
}

export function showHistoryItem(
  projectRoot: string,
  id: string,
  options: { context?: number; maxChars?: number } = {},
):
  | { kind: "ledger"; target: LedgerEntry; before: LedgerEntry[]; after: LedgerEntry[] }
  | { kind: "git"; commit: string; details: string; truncated: boolean } {
  const ctx = Math.max(0, Math.min(options.context ?? 2, 10));
  const maxChars = Math.max(500, options.maxChars ?? 6000);

  if (id.startsWith("git:") || /^[0-9a-f]{7,40}$/i.test(id)) {
    const sha = id.startsWith("git:") ? id.slice(4) : id;
    const raw = execFileSync("git", ["show", "--stat", "--format=fuller", sha], {
      cwd: projectRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const truncated = raw.length > maxChars;
    return {
      kind: "git",
      commit: sha,
      details: truncated ? `${raw.slice(0, maxChars)}\n... (truncated)` : raw,
      truncated,
    };
  }

  const ledger = readLedger(projectRoot);
  const idx = ledger.entries.findIndex((e) => e.id === id);
  if (idx === -1) {
    throw new Error(`History item "${id}" not found in ledger or git`);
  }

  return {
    kind: "ledger",
    target: ledger.entries[idx]!,
    before: ledger.entries.slice(Math.max(0, idx - ctx), idx),
    after: ledger.entries.slice(idx + 1, idx + 1 + ctx),
  };
}
