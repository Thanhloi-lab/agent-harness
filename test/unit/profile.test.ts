import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  DEFAULT_PROFILE_TEMPLATE,
  applyProfileLineUpdate,
  renderPointerBlock,
  upsertMarkedBlock,
  validateProfileContent,
} from "../../src/core/profile.js";
import {
  POINTER_MAX_CHARS,
  PROFILE_MAX_CHARS,
  SKILL_MAX_CHARS,
} from "../../src/core/types.js";
import { readBundledSkillAssets } from "../../src/adapters/skill-installer.js";

describe("profile & static budgets", () => {
  it("keeps default profile, pointer block, and bundled SKILL.md within strict static budgets", () => {
    const defVal = validateProfileContent(DEFAULT_PROFILE_TEMPLATE);
    assert.equal(defVal.ok, true);
    assert.ok(defVal.chars < PROFILE_MAX_CHARS);

    const pointer = renderPointerBlock();
    assert.ok(
      pointer.length <= POINTER_MAX_CHARS,
      `pointer length ${pointer.length} > ${POINTER_MAX_CHARS}`,
    );

    const { skillMd } = readBundledSkillAssets();
    assert.ok(
      skillMd.length <= SKILL_MAX_CHARS,
      `SKILL.md length ${skillMd.length} > ${SKILL_MAX_CHARS}`,
    );

    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
    assert.ok(fmMatch, "SKILL.md must carry YAML frontmatter");
    assert.ok(
      fmMatch[1]!.length <= 280,
      `frontmatter metadata ${fmMatch[1]!.length} > 280 chars`,
    );
  });

  it("rejects profiles exceeding 1,500 chars, secrets, and template braces", () => {
    const big = `${DEFAULT_PROFILE_TEMPLATE}\n${"x".repeat(1600)}`;
    const resBig = validateProfileContent(big);
    assert.equal(resBig.ok, false);
    assert.ok(resBig.errors.some((e) => e.includes("exceeding")));

    const brace = `${DEFAULT_PROFILE_TEMPLATE}\n- Avoid {{ instruction }}`;
    const resBrace = validateProfileContent(brace);
    assert.equal(resBrace.ok, false);
    assert.ok(resBrace.errors.some((e) => e.includes("brace")));

    const secret = `${DEFAULT_PROFILE_TEMPLATE}\n- Key: AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234567`;
    const resSec = validateProfileContent(secret);
    assert.equal(resSec.ok, false);
    assert.ok(resSec.errors.some((e) => e.includes("secret")));
  });

  it("warns about untriggered project skills", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-skillwarn-"));
    try {
      const skillDir = path.join(tmp, ".agents", "skills", "pdf-audit");
      fs.mkdirSync(skillDir, { recursive: true });
      fs.writeFileSync(
        path.join(skillDir, "SKILL.md"),
        "---\nname: pdf-audit\ndescription: audit pdfs\n---\n",
      );
      const res = validateProfileContent(DEFAULT_PROFILE_TEMPLATE, {
        projectRoot: tmp,
      });
      assert.equal(res.ok, true);
      assert.ok(res.warnings.some((w) => w.includes("pdf-audit")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("idempotently upserts marked blocks without altering surrounding user text", () => {
    const orig = "# Project Rules\n\nKeep code clean.\n";
    const block = renderPointerBlock();
    const first = upsertMarkedBlock(orig, block);
    assert.equal(first.changed, true);
    assert.ok(first.content.includes("Keep code clean."));

    const second = upsertMarkedBlock(first.content, block);
    assert.equal(second.changed, false);
    assert.equal(second.content, first.content);
  });

  it("inserts and replaces lines in HARNESS_PROFILE.md sections", () => {
    const added = applyProfileLineUpdate(
      DEFAULT_PROFILE_TEMPLATE,
      "Invariant",
      "Always run tsc before node --test.",
    );
    assert.equal(added.changed, true);
    assert.equal(added.validation.ok, true);
    assert.ok(added.nextContent.includes("- Always run tsc before node --test."));

    const replaced = applyProfileLineUpdate(
      added.nextContent,
      "Invariant",
      "- Run npm test before done.",
      "- Always run tsc before node --test.",
    );
    assert.equal(replaced.changed, true);
    assert.ok(!replaced.nextContent.includes("Always run tsc"));
    assert.ok(replaced.nextContent.includes("- Run npm test before done."));
  });
});
