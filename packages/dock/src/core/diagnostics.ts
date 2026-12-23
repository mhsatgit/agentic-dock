/**
 * Shared diagnostic and validation result primitives for `@agentic-web/dock`.
 */

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface DockDiagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
  readonly suggestion?: string;
}

export interface DiagnosticInput {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly path: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly suggestion?: string | undefined;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly DockDiagnostic[];
  readonly warnings: readonly DockDiagnostic[];
  readonly info: readonly DockDiagnostic[];
  readonly diagnostics: readonly DockDiagnostic[];
}

export function createDiagnostic(input: DiagnosticInput): DockDiagnostic {
  const diagnostic: {
    severity: DiagnosticSeverity;
    code: string;
    message: string;
    path: string;
    line?: number;
    column?: number;
    suggestion?: string;
  } = {
    severity: input.severity,
    code: input.code,
    message: input.message,
    path: input.path,
  };

  if (input.line !== undefined) {
    diagnostic.line = input.line;
  }
  if (input.column !== undefined) {
    diagnostic.column = input.column;
  }
  if (input.suggestion !== undefined) {
    diagnostic.suggestion = input.suggestion;
  }

  return diagnostic;
}

export function summarizeDiagnostics(diagnostics: readonly DockDiagnostic[]): ValidationResult {
  const errors: DockDiagnostic[] = [];
  const warnings: DockDiagnostic[] = [];
  const info: DockDiagnostic[] = [];

  for (const diag of diagnostics) {
    if (diag.severity === "error") {
      errors.push(diag);
    } else if (diag.severity === "warning") {
      warnings.push(diag);
    } else {
      info.push(diag);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    info,
    diagnostics: [...diagnostics],
  };
}
