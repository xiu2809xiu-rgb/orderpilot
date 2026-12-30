/** The injection token for the write path's settings. */
export const CONNECTOR_WRITE_SETTINGS = Symbol("CONNECTOR_WRITE_SETTINGS");

/** What the write path needs from the typed config, handed in by the composition root. */
export interface ConnectorWriteSettings {
  /** Minutes an approval waits to be used. */
  readonly approvalMinutes: number;
}
