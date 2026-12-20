import { parseAgentList } from "../../adapters/registry.js";
import { type InstallAction } from "../../adapters/skill-installer.js";
export interface InitCommandContext {
    installHooks?: (options: {
        projectRoot: string;
        agents: ReturnType<typeof parseAgentList>;
        dryRun: boolean;
    }) => InstallAction[];
}
export declare function runInitCommand(argv: string[], ctx?: InitCommandContext): Promise<number>;
