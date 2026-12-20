import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { normalizeRelPath, safeAppendLineSync } from "./paths.js";
import { detectSecrets, isSensitiveFilePath, redactSecrets } from "./redact.js";
import {
  LEDGER_KINDS,
  LEDGER_SCHEMA_VERSION,
  LEDGER_SCOPES,
  LEDGER_STATUSES,
  REFLECTION_CONFIDENCES,
  REFLECTION_VERDICTS,
  type LedgerEntry,
  type LedgerEvidence,
  type LedgerKind,
  type LedgerScope,
  type LedgerStatus,
  type LessonPayload,
} from "./types.js";

export const LEDGER_REL = ".agents/harness-ledger.jsonl";
export const MAX_SUMMARY_CHARS = 240;

export interface LedgerCorruptLine {
  line: number;
  error: string;
}

export interface LedgerReadResult {
  exists: boolean;
  filePath: string;
  entries: LedgerEntry[];
  corruptLines: LedgerCorruptLine[];
}

export interface AdvisoryOverlap {
  file: string;
  agents: string[];
  entryIds: string[];
}

export function createLedgerId(now: Date = new Date()): string {
  const ts36 = now.getTime().toString(36);
  const rand = crypto.randomBytes(2).toString("hex");
  return `hl_${ts36}_${rand}`;
}

function isOneOf<T extends readonly string[]>(
  arr: T,
  val: unknown,
): val is T[number] {
  return typeof val === "string" && (arr as readonly string[]).includes(val);
}

function sanitizeOptionalString(
  val: unknown,
  field: string,
  maxLen: number,
  errors: string[],
): string | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val !== "string") {
    errors.push(`field "${field}" must be a string (received ${typeof val})`);
    return undefined;
  }
  const clean = val.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  if (clean.length > maxLen) {
    errors.push(
      `field "${field}" is ${clean.length} chars, max allowed is ${maxLen}`,
    );
    return undefined;
  }
  return clean;
}

export function validateLedgerEntryInput(
  raw: unknown,
  options: { redactSecrets?: boolean } = {},
):
  | { ok: true; entry: LedgerEntry; redactedCount: number }
  | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Ledger entry must be a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.v !== undefined) {
    if (typeof obj.v !== "number" || !Number.isInteger(obj.v) || obj.v < 1) {
      errors.push(`field "v" must be integer ${LEDGER_SCHEMA_VERSION}`);
    } else if (obj.v > LEDGER_SCHEMA_VERSION) {
      errors.push(
        `field "v" is ${obj.v}, newer than supported ledger schema v${LEDGER_SCHEMA_VERSION} (upgrade agent-harness instead of guessing)`,
      );
    }
  }

  if (!isOneOf(LEDGER_KINDS, obj.kind)) {
    errors.push(
      `field "kind" must be one of [${LEDGER_KINDS.join(", ")}] (received ${JSON.stringify(obj.kind)})`,
    );
  }

  const scopeVal = obj.scope ?? "workspace";
  if (!isOneOf(LEDGER_SCOPES, scopeVal)) {
    errors.push(
      `field "scope" must be one of [${LEDGER_SCOPES.join(", ")}] (received ${JSON.stringify(scopeVal)})`,
    );
  }

  let status: LedgerStatus | undefined;
  if (obj.status !== undefined && obj.status !== "") {
    if (!isOneOf(LEDGER_STATUSES, obj.status)) {
      errors.push(
        `field "status" must be one of [${LEDGER_STATUSES.join(", ")}] (received ${JSON.stringify(obj.status)})`,
      );
    } else {
      status = obj.status;
    }
  }

  const agent =
    sanitizeOptionalString(obj.agent ?? "unknown", "agent", 64, errors) ??
    "unknown";

  let summary = sanitizeOptionalString(
    obj.summary,
    "summary",
    MAX_SUMMARY_CHARS,
    errors,
  );
  if (!summary) {
    errors.push(`field "summary" is required and must be a non-empty string`);
  }

  let tags: string[] | undefined;
  if (obj.tags !== undefined) {
    if (!Array.isArray(obj.tags)) {
      errors.push(`field "tags" must be an array of strings`);
    } else {
      const cleaned = [
        ...new Set(
          obj.tags
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean),
        ),
      ].slice(0, 12);
      if (cleaned.length > 0) tags = cleaned;
    }
  }

  let files: string[] | undefined;
  if (obj.files !== undefined) {
    if (!Array.isArray(obj.files)) {
      errors.push(`field "files" must be an array of repo-relative paths`);
    } else {
      const outFiles: string[] = [];
      for (const f of obj.files) {
        if (typeof f !== "string" || !f.trim()) {
          errors.push(`field "files" items must be non-empty strings`);
          continue;
        }
        try {
          const norm = normalizeRelPath(f);
          if (isSensitiveFilePath(norm)) {
            errors.push(
              `field "files" refuses sensitive path ${JSON.stringify(norm)}`,
            );
            continue;
          }
          if (!outFiles.includes(norm)) outFiles.push(norm);
        } catch (err) {
          errors.push(`field "files": ${(err as Error).message}`);
        }
      }
      if (outFiles.length > 0) files = outFiles;
    }
  }

  let evidence: LedgerEvidence | undefined;
  if (obj.evidence !== undefined && obj.evidence !== null) {
    if (typeof obj.evidence !== "object" || Array.isArray(obj.evidence)) {
      errors.push(`field "evidence" must be an object`);
    } else {
      const ev = obj.evidence as Record<string, unknown>;
      const built: LedgerEvidence = {};
      const ref = sanitizeOptionalString(ev.ref, "evidence.ref", 120, errors);
      if (ref) built.ref = ref;
      const cmd = sanitizeOptionalString(ev.cmd, "evidence.cmd", 300, errors);
      if (cmd) built.cmd = cmd;
      const commit = sanitizeOptionalString(
        ev.commit,
        "evidence.commit",
        64,
        errors,
      );
      if (commit) built.commit = commit;
      const spill = sanitizeOptionalString(
        ev.spill,
        "evidence.spill",
        260,
        errors,
      );
      if (spill) built.spill = spill;
      const excerpt = sanitizeOptionalString(
        ev.excerpt,
        "evidence.excerpt",
        400,
        errors,
      );
      if (excerpt) built.excerpt = excerpt;
      if (ev.exitCode !== undefined && ev.exitCode !== null) {
        if (typeof ev.exitCode !== "number" || !Number.isInteger(ev.exitCode)) {
          errors.push(
            `field "evidence.exitCode" must be an integer (received ${JSON.stringify(ev.exitCode)})`,
          );
        } else {
          built.exitCode = ev.exitCode;
        }
      }
      if (Object.keys(built).length > 0) evidence = built;
    }
  }

  let lesson: LessonPayload | undefined;
  if (obj.lesson !== undefined || obj.kind === "lesson") {
    if (!obj.lesson || typeof obj.lesson !== "object" || Array.isArray(obj.lesson)) {
      errors.push(
        `field "lesson" is required as an object when kind="lesson" ({ cue, rule, verdict, confidence })`,
      );
    } else {
      const l = obj.lesson as Record<string, unknown>;
      const cue = sanitizeOptionalString(l.cue, "lesson.cue", 240, errors);
      const rule = sanitizeOptionalString(l.rule, "lesson.rule", 360, errors);
      if (!cue) errors.push(`field "lesson.cue" is required`);
      if (!rule) errors.push(`field "lesson.rule" is required`);
      if (!isOneOf(REFLECTION_VERDICTS, l.verdict)) {
        errors.push(
          `field "lesson.verdict" must be one of [${REFLECTION_VERDICTS.join(", ")}] (received ${JSON.stringify(l.verdict)})`,
        );
      }
      if (!isOneOf(REFLECTION_CONFIDENCES, l.confidence)) {
        errors.push(
          `field "lesson.confidence" must be one of [${REFLECTION_CONFIDENCES.join(", ")}] (received ${JSON.stringify(l.confidence)})`,
        );
      }
      const supersedes = sanitizeOptionalString(
        l.supersedes,
        "lesson.supersedes",
        64,
        errors,
      );
      if (
        cue &&
        rule &&
        isOneOf(REFLECTION_VERDICTS, l.verdict) &&
        isOneOf(REFLECTION_CONFIDENCES, l.confidence)
      ) {
        lesson = {
          cue,
          rule,
          verdict: l.verdict,
          confidence: l.confidence,
          ...(supersedes ? { supersedes } : {}),
        };
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const id =
    sanitizeOptionalString(obj.id, "id", 64, errors) ?? createLedgerId();
  const ts =
    sanitizeOptionalString(obj.ts, "ts", 40, errors) ??
    new Date().toISOString();

  let redactedCount = 0;
  const checkOrRedact = (text: string, field: string): string => {
    const secrets = detectSecrets(text);
    if (secrets.length === 0) return text;
    if (options.redactSecrets) {
      const r = redactSecrets(text);
      redactedCount += r.count;
      return r.text;
    }
    const kinds = [...new Set(secrets.map((s) => s.kind))].join(", ");
    errors.push(
      `field "${field}" contains potential secret (${kinds}); remove secrets or pass --redact`,
    );
    return text;
  };

  summary = checkOrRedact(summary!, "summary");
  if (evidence?.cmd) evidence.cmd = checkOrRedact(evidence.cmd, "evidence.cmd");
  if (evidence?.excerpt) {
    evidence.excerpt = checkOrRedact(evidence.excerpt, "evidence.excerpt");
  }
  if (lesson) {
    lesson.cue = checkOrRedact(lesson.cue, "lesson.cue");
    lesson.rule = checkOrRedact(lesson.rule, "lesson.rule");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const entry: LedgerEntry = {
    v: LEDGER_SCHEMA_VERSION,
    id,
    ts,
    kind: obj.kind as LedgerKind,
    agent,
    scope: scopeVal as LedgerScope,
    ...(status ? { status } : {}),
    summary,
    ...(tags ? { tags } : {}),
    ...(files ? { files } : {}),
    ...(evidence ? { evidence } : {}),
    ...(lesson ? { lesson } : {}),
  };

  return { ok: true, entry, redactedCount };
}

export function appendLedgerEntry(
  projectRoot: string,
  raw: unknown,
  options: { redactSecrets?: boolean } = {},
): { entry: LedgerEntry; redactedCount: number; filePath: string } {
  const validated = validateLedgerEntryInput(raw, options);
  if (!validated.ok) {
    throw new Error(validated.errors.join("; "));
  }
  const filePath = path.join(projectRoot, LEDGER_REL);
  safeAppendLineSync(filePath, JSON.stringify(validated.entry));
  return {
    entry: validated.entry,
    redactedCount: validated.redactedCount,
    filePath,
  };
}

export function readLedger(projectRoot: string): LedgerReadResult {
  const filePath = path.join(projectRoot, LEDGER_REL);
  if (!fs.existsSync(filePath)) {
    return { exists: false, filePath, entries: [], corruptLines: [] };
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const entries: LedgerEntry[] = [];
  const corruptLines: LedgerCorruptLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]!.trim();
    if (!ln) continue;
    try {
      const parsed = JSON.parse(ln) as Record<string, unknown>;
      const checked = validateLedgerEntryInput(parsed, { redactSecrets: true });
      if (!checked.ok) {
        corruptLines.push({ line: i + 1, error: checked.errors.join("; ") });
        continue;
      }
      entries.push(checked.entry);
    } catch (err) {
      corruptLines.push({
        line: i + 1,
        error: `Malformed JSON: ${(err as Error).message}`,
      });
    }
  }

  return { exists: true, filePath, entries, corruptLines };
}

/**
 * Advisory write-scope overlap detection (non-blocking) across recent open handoff/error records
 * authored by different agents.
 */
export function detectAdvisoryFileOverlaps(
  entries: readonly LedgerEntry[],
  windowHours = 48,
  nowMs: number = Date.now(),
): AdvisoryOverlap[] {
  const cutoff = nowMs - windowHours * 3600 * 1000;
  const byFile = new Map<string, { agents: Set<string>; ids: string[] }>();

  for (const e of entries) {
    if (!e.files || e.files.length === 0) continue;
    if (e.kind !== "handoff" && e.kind !== "error") continue;
    if (e.status === "resolved" || e.status === "superseded") continue;
    const t = Date.parse(e.ts);
    if (Number.isFinite(t) && t < cutoff) continue;

    for (const f of e.files) {
      const rec = byFile.get(f) ?? { agents: new Set<string>(), ids: [] };
      rec.agents.add(e.agent);
      rec.ids.push(e.id);
      byFile.set(f, rec);
    }
  }

  const overlaps: AdvisoryOverlap[] = [];
  for (const [file, rec] of byFile.entries()) {
    if (rec.agents.size >= 2) {
      overlaps.push({
        file,
        agents: [...rec.agents].sort(),
        entryIds: rec.ids,
      });
    }
  }
  return overlaps.sort((a, b) => a.file.localeCompare(b.file));
}
