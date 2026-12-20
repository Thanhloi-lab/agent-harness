import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "./paths.js";
import {
  DEFAULT_ARG_PREVIEW_CHARS,
  DEFAULT_GUARD_THRESHOLDS,
  type GuardConfig,
} from "./types.js";

export const DEFAULT_GUARD_EXCLUDE = [
  "todo_write",
  "update_steps",
  "update_focus",
  "update_goal",
  "team_task_update",
] as const;

export const DEFAULT_GUARD_RESTART_AFTER = [
  "wait_agent",
  "job_output",
  "ask_user_question",
  "ask_question",
] as const;

export interface GuardState {
  key: string;
  count: number;
  updatedAt: number;
}

export interface GuardObservation {
  toolName: string;
  args: unknown;
  isError?: boolean;
}

export interface GuardDecision {
  count: number;
  reminder?: string;
  tier?: "gentle" | "detailed";
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(rec).sort()) {
      out[k] = sortJsonValue(rec[k]);
    }
    return out;
  }
  return value;
}

/**
 * Deterministic canonical JSON representation of tool arguments (property-order independent).
 */
export function canonicalizeArgs(value: unknown): string {
  try {
    return JSON.stringify(sortJsonValue(value)) ?? "null";
  } catch {
    return String(value);
  }
}

export function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  return new RegExp(`^${escaped.replaceAll("*", ".*")}$`);
}

export function previewCanonicalArgs(canonical: string, cap: number): string {
  if (canonical.length <= cap) return canonical;
  return `${canonical.slice(0, cap)}... (+${canonical.length - cap} more chars)`;
}

export interface NormalizedGuardConfig {
  thresholds: number[];
  include: RegExp[];
  exclude: RegExp[];
  restartCountAfter: RegExp[];
  argumentsPreviewChars: number;
}

export function validateGuardConfig(
  cfg: GuardConfig = {},
): NormalizedGuardConfig {
  const rawThresholds = cfg.thresholds ?? [...DEFAULT_GUARD_THRESHOLDS];
  if (!Array.isArray(rawThresholds) || rawThresholds.length === 0) {
    throw new Error("guard.thresholds must be a non-empty array of integers >= 2");
  }
  for (const t of rawThresholds) {
    if (!Number.isInteger(t) || t < 2) {
      throw new Error(
        `guard.thresholds contains invalid value ${t} (must be integer >= 2)`,
      );
    }
  }
  if (new Set(rawThresholds).size !== rawThresholds.length) {
    throw new Error("guard.thresholds must not contain duplicate values");
  }
  const thresholds = [...rawThresholds].sort((a, b) => a - b);

  const previewChars = cfg.argumentsPreviewChars ?? DEFAULT_ARG_PREVIEW_CHARS;
  if (!Number.isInteger(previewChars) || previewChars < 1) {
    throw new Error(
      `guard.argumentsPreviewChars must be an integer >= 1 (received ${previewChars})`,
    );
  }

  return {
    thresholds,
    include: (cfg.include ?? []).map(wildcardToRegExp),
    exclude: (cfg.exclude ?? [...DEFAULT_GUARD_EXCLUDE]).map(wildcardToRegExp),
    restartCountAfter: (
      cfg.restartCountAfter ?? [...DEFAULT_GUARD_RESTART_AFTER]
    ).map(wildcardToRegExp),
    argumentsPreviewChars: previewChars,
  };
}

const GENTLE_REMINDER =
  "You are repeating the exact same tool call with identical arguments. " +
  "Inspect the previous result carefully before calling again: if the task is not complete, " +
  "change approach or arguments instead of repeating the identical call.";

function detailedReminder(
  toolName: string,
  count: number,
  preview: string,
): string {
  return [
    "Repeated tool call detected:",
    `- tool: ${toolName}`,
    `- consecutive_calls: ${count}`,
    `- arguments: ${preview}`,
    "The repeated calls are not making progress. Do not call this tool with these exact arguments again; choose a different action, adjust arguments, or conclude if you have enough evidence.",
  ].join("\n");
}

/**
 * Pure state-transition observer for advisory repeat-tool reminders.
 * Never vetoes calls.
 */
export function observeToolCall(
  prevState: GuardState | null,
  obs: GuardObservation,
  config: NormalizedGuardConfig,
  nowMs: number = Date.now(),
): { nextState: GuardState | null; decision: GuardDecision } {
  const { toolName, args, isError } = obs;

  if (
    !isError &&
    config.restartCountAfter.some((rx) => rx.test(toolName))
  ) {
    return { nextState: null, decision: { count: 0 } };
  }

  if (
    config.include.length > 0 &&
    !config.include.some((rx) => rx.test(toolName))
  ) {
    return { nextState: prevState, decision: { count: prevState?.count ?? 0 } };
  }
  if (config.exclude.some((rx) => rx.test(toolName))) {
    return { nextState: prevState, decision: { count: prevState?.count ?? 0 } };
  }

  const canonical = canonicalizeArgs(args);
  const key = JSON.stringify([toolName, canonical]);
  const count = prevState && prevState.key === key ? prevState.count + 1 : 1;
  const nextState: GuardState = { key, count, updatedAt: nowMs };

  if (!config.thresholds.includes(count)) {
    return { nextState, decision: { count } };
  }

  if (count === config.thresholds[0]) {
    return {
      nextState,
      decision: { count, tier: "gentle", reminder: GENTLE_REMINDER },
    };
  }

  return {
    nextState,
    decision: {
      count,
      tier: "detailed",
      reminder: detailedReminder(
        toolName,
        count,
        previewCanonicalArgs(canonical, config.argumentsPreviewChars),
      ),
    },
  };
}

export function guardStatePath(projectRoot: string, sessionKey: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(sessionKey)
    .digest("hex")
    .slice(0, 12);
  return path.join(projectRoot, ".agents", ".cache", `guard-${hash}.json`);
}

export function loadGuardState(
  statePath: string,
  ttlMs = 30 * 60 * 1000,
  nowMs: number = Date.now(),
): GuardState | null {
  if (!fs.existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8")) as GuardState;
    if (
      typeof parsed?.key !== "string" ||
      typeof parsed?.count !== "number" ||
      typeof parsed?.updatedAt !== "number"
    ) {
      return null;
    }
    if (nowMs - parsed.updatedAt > ttlMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveGuardState(
  statePath: string,
  state: GuardState | null,
): void {
  if (!state) {
    if (fs.existsSync(statePath)) {
      try {
        fs.unlinkSync(statePath);
      } catch {
        // ignore race
      }
    }
    return;
  }
  atomicWriteFileSync(statePath, JSON.stringify(state));
}
