/**
 * What the factory builds a connector from. A typed object it is given:
 * nothing under `connectors/` reads the environment, and `AppConfig` stays the
 * one place that does. `synthetic` is the only source today; the Business
 * Central adapter and its settings are planned in P-20's next step.
 */
export interface ConnectorSettings {
  readonly source: "synthetic";
}

export const DEFAULT_CONNECTOR_SETTINGS: ConnectorSettings = {
  source: "synthetic",
};
