import type { BusinessCentralSettings } from "./business-central/business-central-settings.js";

/**
 * What the factory builds a connector from. A typed object it is given:
 * nothing under `connectors/` reads the environment, and `AppConfig` stays the
 * one place that does. Two sources exist: the offline synthetic set, and the
 * Business Central adapter (read path), which carries its own settings.
 */
export type ConnectorSettings =
  | { readonly source: "synthetic" }
  | {
      readonly source: "business-central";
      readonly businessCentral: BusinessCentralSettings;
    };

export const DEFAULT_CONNECTOR_SETTINGS: ConnectorSettings = {
  source: "synthetic",
};
