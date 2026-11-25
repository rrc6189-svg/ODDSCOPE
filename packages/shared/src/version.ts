/** Version of the mathematical engine. Recorded with every saved/shared run for reproducibility. */
export const ENGINE_VERSION = '0.1.0';

/** Version of the persisted data schema (IndexedDB records, share URLs). Bump on breaking changes. */
export const SCHEMA_VERSION = 1;

export interface VersionStamp {
  engineVersion: string;
  schemaVersion: number;
}

export function versionStamp(): VersionStamp {
  return { engineVersion: ENGINE_VERSION, schemaVersion: SCHEMA_VERSION };
}
