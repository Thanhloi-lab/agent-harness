import path from "node:path";

export interface SecretMatch {
  kind: string;
  preview: string;
}

interface SecretPattern {
  kind: string;
  regex: RegExp;
}

const SECRET_PATTERNS: readonly SecretPattern[] = [
  {
    kind: "pem_private_key",
    regex:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    kind: "anthropic_api_key",
    regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    kind: "openai_api_key",
    regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{24,}\b/g,
  },
  {
    kind: "google_api_key",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    kind: "github_token",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  },
  {
    kind: "aws_access_key",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    kind: "slack_token",
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
  },
  {
    kind: "bearer_token",
    regex: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}={0,2}\b/g,
  },
  {
    kind: "generic_secret_assignment",
    regex:
      /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|password|passwd)\b\s*[:=]\s*["']?([A-Za-z0-9._~+/=-]{16,})["']?/gi,
  },
];

const PLACEHOLDER_TOKENS = new Set([
  "your_api_key_here",
  "changeme_secret_value",
  "example_token_value",
  "placeholder_secret_1234",
]);

function maskPreview(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= 10) return "***";
  return `${clean.slice(0, 6)}...${clean.slice(-3)}`;
}

export function detectSecrets(input: string): SecretMatch[] {
  const found: SecretMatch[] = [];
  for (const { kind, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(input)) !== null) {
      const candidate = (m[1] ?? m[0]).trim();
      const lower = candidate.toLowerCase();
      if (
        PLACEHOLDER_TOKENS.has(lower) ||
        /^x{8,}$/i.test(candidate) ||
        /^0{8,}$/.test(candidate) ||
        /example|dummy|sample|redact/i.test(candidate)
      ) {
        continue;
      }
      found.push({ kind, preview: maskPreview(m[0]) });
    }
  }
  return found;
}

export function redactSecrets(input: string): {
  text: string;
  count: number;
  kinds: string[];
} {
  let text = input;
  let count = 0;
  const kinds = new Set<string>();

  for (const { kind, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    text = text.replace(regex, (full, captured?: string) => {
      const check = (typeof captured === "string" ? captured : full).trim();
      const lower = check.toLowerCase();
      if (
        PLACEHOLDER_TOKENS.has(lower) ||
        /^x{8,}$/i.test(check) ||
        /^0{8,}$/.test(check) ||
        /example|dummy|sample|redact/i.test(check)
      ) {
        return full;
      }
      count++;
      kinds.add(kind);
      if (typeof captured === "string" && captured.length > 0) {
        return full.replace(captured, `[REDACTED:${kind}]`);
      }
      return `[REDACTED:${kind}]`;
    });
  }

  return { text, count, kinds: [...kinds].sort() };
}

const SENSITIVE_BASENAMES = new Set([
  ".env",
  "auth.json",
  "credentials.json",
  "secrets.json",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  ".npmrc",
  ".netrc",
]);

export function isSensitiveFilePath(filePath: string): boolean {
  const base = path.basename(filePath.replaceAll("\\", "/")).toLowerCase();
  if (SENSITIVE_BASENAMES.has(base)) return true;
  if (base.startsWith(".env.") && base !== ".env.example" && base !== ".env.sample") {
    return true;
  }
  if (/\.(pem|key|p12|pfx|kdbx)$/.test(base)) return true;
  return false;
}
