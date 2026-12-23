/**
 * Public entry point for `@agentic-web/dock`.
 *
 * Day 1 establishes package identity, specification profile metadata, and
 * strict architectural boundaries. Multi-agent execution, schema validation,
 * provider routing, MCP/WebMCP, CRUSE, and Lit 3 Web Components are added in
 * subsequent milestones.
 */

export const AGENTIC_DOCK_PACKAGE = "@agentic-web/dock" as const;
export const AGENTIC_DOCK_VERSION = "0.1.0-alpha.0" as const;
export const SUPPORTED_SPEC_PROFILE = "Open Agentic Web MVP Profile 0.3" as const;

export interface DockFoundationInfo {
  readonly packageName: typeof AGENTIC_DOCK_PACKAGE;
  readonly version: typeof AGENTIC_DOCK_VERSION;
  readonly specProfile: typeof SUPPORTED_SPEC_PROFILE;
  readonly status: "day-01-foundation";
  readonly strictCspSafe: true;
}

/**
 * Returns immutable Day 1 metadata describing the `@agentic-web/dock` package
 * foundation for host integration checks.
 */
export function getDockFoundationInfo(): DockFoundationInfo {
  return {
    packageName: AGENTIC_DOCK_PACKAGE,
    version: AGENTIC_DOCK_VERSION,
    specProfile: SUPPORTED_SPEC_PROFILE,
    status: "day-01-foundation",
    strictCspSafe: true,
  };
}

export * from "./core/index.js";
