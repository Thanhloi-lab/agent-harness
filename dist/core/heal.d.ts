/**
 * Clean-room boundary argument coercion and field-named schema validation.
 *
 * Heals mechanically recognizable double-encoded JSON scalar/collection strings
 * (e.g. `"\"fix\""`, `"true"`, `"null"`, `"42"`, `"[1,2]"`) and strips copy-syntax
 * debris ONLY on enum/membership fields — never mutating free-text fields.
 */
export type PrimitiveSchemaType = "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
export interface FieldSchema {
    type: PrimitiveSchemaType;
    enum?: readonly unknown[];
    nullable?: boolean;
    required?: boolean;
    itemsType?: "string" | "number" | "object";
    freeText?: boolean;
}
export interface ObjectSchema {
    fields: Record<string, FieldSchema>;
}
/**
 * Strip surrounding copy-syntax debris (whitespace, colons, quotes, backticks)
 * strictly for membership/enum comparisons. Never call on free text.
 */
export declare function trimMembershipDebris(value: string): string;
/**
 * Coerce recognizable double-encoded string arguments against `schema`.
 * Returns the exact original reference when no field required healing.
 */
export declare function coerceBoundaryArgs(input: unknown, schema: ObjectSchema): {
    value: unknown;
    healedFields: string[];
};
/**
 * Heal then validate an argument object, returning actionable field-named errors
 * listing expected types and allowed enum values.
 */
export declare function validateWithFieldErrors(input: unknown, schema: ObjectSchema): {
    ok: true;
    data: Record<string, unknown>;
    healedFields: string[];
} | {
    ok: false;
    errors: string[];
};
