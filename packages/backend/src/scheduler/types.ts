export interface SelectionTrace {
  mode: "latent" | "exploration" | "unavailable";
  /** Weak clusters with their patterns and share of the cluster draw. */
  clusters: { patterns: string[]; share: number }[];
  silhouette: number | null;
  chosenCluster: number | null;
  /** Highest-probability records of this draw. */
  topRecords: { recordId: string; probability: number }[];
}

export interface SelectedPair {
  recordId: string;
  personaId: string;
  /** Why this pair was drawn; for debugging, tests and the simulation. */
  trace?: SelectionTrace;
}
