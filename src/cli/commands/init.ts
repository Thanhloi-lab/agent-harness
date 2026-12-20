import { parseArgs } from "node:util";
import { parseAgentList } from "../../adapters/registry.js";
import {
  initProject,
  installGlobalSkills,
  type InstallAction,
} from "../../adapters/skill-installer.js";
import { resolveProjectRoot } from "../../core/paths.js";

export interface InitCommandContext {
  installHooks?: (options: {
    projectRoot: string;
    agents: ReturnType<typeof parseAgentList>;
    dryRun: boolean;
  }) => InstallAction[];
}

export async function runInitCommand(
  argv: string[],
  ctx: InitCommandContext = {},
): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      global: { type: "boolean", default: false },
      project: { type: "boolean", default: false },
      agents: { type: "string" },
      "with-pointer": { type: "boolean", default: false },
      "with-hooks": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      cwd: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log(
      [
        "Usage: agent-harness init [--global] [--project] [--agents a,b] [--with-pointer] [--with-hooks] [--dry-run] [--json]",
        "",
        "Defaults to --project when neither --global nor --project is specified.",
      ].join("\n"),
    );
    return 0;
  }

  const doGlobal = Boolean(values.global);
  const doProject = Boolean(values.project) || !doGlobal;
  const agents = parseAgentList(values.agents);
  const dryRun = Boolean(values["dry-run"]);
  const withPointer = Boolean(values["with-pointer"]);
  const withHooks = Boolean(values["with-hooks"]);
  const projectRoot = resolveProjectRoot(values.cwd);

  const actions: InstallAction[] = [];

  if (doGlobal) {
    const res = installGlobalSkills({
      agents,
      withPointer,
      dryRun,
    });
    actions.push(...res.actions);
  }

  if (doProject) {
    const res = initProject({
      projectRoot,
      agents,
      withPointer,
      dryRun,
    });
    actions.push(...res.actions);

    if (withHooks && ctx.installHooks) {
      actions.push(
        ...ctx.installHooks({
          projectRoot,
          agents: agents.length > 0 ? agents : ["claude", "codex"],
          dryRun,
        }),
      );
    }
  }

  if (values.json) {
    console.log(JSON.stringify({ dryRun, projectRoot, actions }, null, 2));
    return 0;
  }

  const prefix = dryRun ? "[dry-run] " : "";
  for (const act of actions) {
    const tag = act.action.toUpperCase().padEnd(6);
    console.log(`${prefix}${tag} ${act.target} — ${act.detail}`);
  }
  return 0;
}
