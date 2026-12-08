export type VariableScopeSource = "environment" | "collection" | "global";

export interface VariableScopeEntry {
  key?: string;
  value?: unknown;
  disabled?: boolean;
  secret?: boolean;
}

export interface VariableInspectionResult {
  name: string;
  resolved: boolean;
  value?: string;
  source?: VariableScopeSource;
  secret: boolean;
}

export interface VariableInspectionScopes {
  environment?: VariableScopeEntry[];
  collection?: VariableScopeEntry[];
  global?: VariableScopeEntry[];
}

const SCOPE_ORDER: VariableScopeSource[] = [
  "environment",
  "collection",
  "global",
];

/**
 * Inspect a single variable name across active scopes using standard precedence:
 * environment > collection > global.
 */
export function inspectVariableReference(
  rawName: string,
  scopes: VariableInspectionScopes,
): VariableInspectionResult {
  const name = rawName.trim();
  if (!name) {
    return { name: "", resolved: false, secret: false };
  }
  for (const source of SCOPE_ORDER) {
    const entries = scopes[source] ?? [];
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (!entry || entry.disabled || entry.key !== name) {
        continue;
      }
      return {
        name,
        resolved: true,
        value: String(entry.value ?? ""),
        source,
        secret: Boolean(entry.secret),
      };
    }
  }
  return { name, resolved: false, secret: false };
}
