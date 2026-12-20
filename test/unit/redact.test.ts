import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectSecrets,
  isSensitiveFilePath,
  redactSecrets,
} from "../../src/core/redact.js";

describe("redact", () => {
  it("detects and redacts common secret tokens without leaking raw value", () => {
    const sample = [
      "token=sk-proj-abc1234567890123456789012345",
      "google=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234567",
      "auth=Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig123456",
      "gh=ghp_1234567890abcdefghijklmnopqrstuvwxyz",
    ].join(" ");

    const matches = detectSecrets(sample);
    assert.ok(matches.length >= 4);
    for (const m of matches) {
      assert.ok(!m.preview.includes("1234567890abcdefghijklmnopqrstuvwxyz"));
    }

    const res = redactSecrets(sample);
    assert.ok(res.count >= 4);
    assert.ok(!res.text.includes("sk-proj-abc1234567890123456789012345"));
    assert.ok(!res.text.includes("AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234567"));
    assert.ok(res.text.includes("[REDACTED:"));
  });

  it("ignores obvious placeholders and flags sensitive filenames", () => {
    assert.equal(detectSecrets("api_key=your_api_key_here").length, 0);
    assert.equal(isSensitiveFilePath(".env"), true);
    assert.equal(isSensitiveFilePath("config/.env.production"), true);
    assert.equal(isSensitiveFilePath(".env.example"), false);
    assert.equal(isSensitiveFilePath("secrets/server.pem"), true);
    assert.equal(isSensitiveFilePath("src/index.ts"), false);
  });
});
