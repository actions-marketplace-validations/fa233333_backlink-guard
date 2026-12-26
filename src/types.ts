export type SourceKind = "markdown" | "jsonl" | "issue" | "pull" | "comment" | "tutorial";

export interface Reference {
  sourceId: string;
  sourceUrl: string;
  file: string;
  line: number;
  column: number;
  target: string;
  kind: SourceKind;
}

export type PageState = "valid" | "missing-page" | "missing-anchor" | "unknown";

export interface Resolution {
  state: PageState;
  reason: string;
  hops: string[];
  finalUrl: string | null;
  redirected: boolean;
}

export type Verdict = "new-failure" | "historical" | "fixed" | "compatible" | "unknown";

export interface Finding {
  target: string;
  verdict: Verdict;
  base: Resolution;
  head: Resolution;
  references: Array<{
    sourceId: string;
    sourceUrl: string;
    file: string;
    line: number;
    column: number;
  }>;
  suggestion: string | null;
}

export interface Coverage {
  sources: Array<{
    id: string;
    type: string;
    location: string;
    references: number;
    skipped: number;
  }>;
  snapshot: string;
  truncated: boolean;
  failures: string[];
}

export interface Report {
  schemaVersion: 1;
  generatedAt: string;
  coverage: Coverage;
  summary: {
    references: number;
    uniqueTargets: number;
    sources: number;
    newFailures: number;
    newFailureTargets: number;
    historical: number;
    fixed: number;
    compatible: number;
    unknown: number;
    empty: boolean;
    message: string | null;
  };
  findings: Finding[];
  warnings: string[];
}

export class GuardError extends Error {
  readonly exitCode = 2;
  constructor(message: string) {
    super(message);
    this.name = "GuardError";
  }
}
