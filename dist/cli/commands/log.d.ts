export interface LogCommandOptions {
    healPayload?: (raw: unknown) => unknown;
}
export declare function runLogCommand(argv: string[], opts?: LogCommandOptions): Promise<number>;
