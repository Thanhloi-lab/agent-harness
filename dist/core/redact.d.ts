export interface SecretMatch {
    kind: string;
    preview: string;
}
export declare function detectSecrets(input: string): SecretMatch[];
export declare function redactSecrets(input: string): {
    text: string;
    count: number;
    kinds: string[];
};
export declare function isSensitiveFilePath(filePath: string): boolean;
