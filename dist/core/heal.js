/**
 * Clean-room boundary argument coercion and field-named schema validation.
 *
 * Heals mechanically recognizable double-encoded JSON scalar/collection strings
 * (e.g. `"\"fix\""`, `"true"`, `"null"`, `"42"`, `"[1,2]"`) and strips copy-syntax
 * debris ONLY on enum/membership fields — never mutating free-text fields.
 */
/**
 * Strip surrounding copy-syntax debris (whitespace, colons, quotes, backticks)
 * strictly for membership/enum comparisons. Never call on free text.
 */
export function trimMembershipDebris(value) {
    return value.replace(/^[\s:."'`]+/, "").replace(/[\s:."'`]+$/, "");
}
function tryJsonParse(raw) {
    try {
        return { ok: true, value: JSON.parse(raw) };
    }
    catch {
        return { ok: false };
    }
}
function matchesType(val, field) {
    if (val === null)
        return field.type === "null" || Boolean(field.nullable);
    switch (field.type) {
        case "string":
            return typeof val === "string";
        case "boolean":
            return typeof val === "boolean";
        case "number":
            return typeof val === "number" && Number.isFinite(val);
        case "integer":
            return typeof val === "number" && Number.isSafeInteger(val);
        case "array":
            return Array.isArray(val);
        case "object":
            return typeof val === "object" && !Array.isArray(val);
        case "null":
            return val === null;
    }
}
function coerceSingleField(raw, field) {
    if (typeof raw !== "string")
        return raw;
    if (field.freeText)
        return raw;
    const parsed = tryJsonParse(raw);
    // 1. Enum / literal union membership check.
    if (field.enum && field.enum.length > 0) {
        if (field.enum.includes(raw))
            return raw;
        if (parsed.ok && field.enum.includes(parsed.value))
            return parsed.value;
        const stripped = trimMembershipDebris(raw);
        if (field.enum.includes(stripped))
            return stripped;
        if (parsed.ok && typeof parsed.value === "string") {
            const strippedParsed = trimMembershipDebris(parsed.value);
            if (field.enum.includes(strippedParsed))
                return strippedParsed;
        }
    }
    // 2. Nullable union ("null" -> null).
    if ((field.nullable || field.type === "null") && parsed.ok && parsed.value === null) {
        return null;
    }
    // 3. Scalar / collection JSON-encoded strings.
    if (field.type === "boolean" && parsed.ok && typeof parsed.value === "boolean") {
        return parsed.value;
    }
    if (field.type === "number" &&
        parsed.ok &&
        typeof parsed.value === "number" &&
        Number.isFinite(parsed.value)) {
        return parsed.value;
    }
    if (field.type === "integer" &&
        parsed.ok &&
        typeof parsed.value === "number" &&
        Number.isSafeInteger(parsed.value)) {
        return parsed.value;
    }
    if (field.type === "array" && parsed.ok && Array.isArray(parsed.value)) {
        return parsed.value;
    }
    if (field.type === "object" &&
        parsed.ok &&
        parsed.value !== null &&
        typeof parsed.value === "object" &&
        !Array.isArray(parsed.value)) {
        return parsed.value;
    }
    return raw;
}
/**
 * Coerce recognizable double-encoded string arguments against `schema`.
 * Returns the exact original reference when no field required healing.
 */
export function coerceBoundaryArgs(input, schema) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return { value: input, healedFields: [] };
    }
    const src = input;
    let copy = null;
    const healedFields = [];
    for (const [key, field] of Object.entries(schema.fields)) {
        if (!(key in src))
            continue;
        const before = src[key];
        const after = coerceSingleField(before, field);
        if (after !== before) {
            copy ??= { ...src };
            copy[key] = after;
            healedFields.push(key);
        }
    }
    return { value: copy ?? input, healedFields };
}
function previewVal(val) {
    const s = JSON.stringify(val);
    if (s === undefined)
        return "undefined";
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}
/**
 * Heal then validate an argument object, returning actionable field-named errors
 * listing expected types and allowed enum values.
 */
export function validateWithFieldErrors(input, schema) {
    const { value, healedFields } = coerceBoundaryArgs(input, schema);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {
            ok: false,
            errors: [`Expected a JSON object of arguments (received ${typeof value})`],
        };
    }
    const obj = value;
    const errors = [];
    for (const [key, field] of Object.entries(schema.fields)) {
        const val = obj[key];
        if (val === undefined) {
            if (field.required) {
                const hint = field.enum
                    ? ` (expected one of: ${field.enum.map((e) => JSON.stringify(e)).join(", ")})`
                    : ` (expected ${field.type})`;
                errors.push(`Missing required field "${key}"${hint}`);
            }
            continue;
        }
        if (!matchesType(val, field)) {
            const expected = field.nullable ? `${field.type} | null` : field.type;
            errors.push(`Field "${key}" expects ${expected}, received ${val === null ? "null" : Array.isArray(val) ? "array" : typeof val} (${previewVal(val)})`);
            continue;
        }
        if (field.enum && field.enum.length > 0 && val !== null) {
            if (!field.enum.includes(val)) {
                errors.push(`Field "${key}" has invalid value ${previewVal(val)}; allowed values: ${field.enum.map((e) => JSON.stringify(e)).join(", ")}`);
            }
        }
        if (field.type === "array" && field.itemsType && Array.isArray(val)) {
            for (let i = 0; i < val.length; i++) {
                const item = val[i];
                const okItem = field.itemsType === "object"
                    ? item !== null && typeof item === "object" && !Array.isArray(item)
                    : typeof item === field.itemsType;
                if (!okItem) {
                    errors.push(`Field "${key}[${i}]" expects ${field.itemsType}, received ${typeof item} (${previewVal(item)})`);
                    break;
                }
            }
        }
    }
    if (errors.length > 0)
        return { ok: false, errors };
    return { ok: true, data: obj, healedFields };
}
