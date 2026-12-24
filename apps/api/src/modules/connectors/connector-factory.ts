import type { DatasetSource } from "../../common/synthetic-source.js";
import type { ConnectorSettings } from "./connector-settings.js";
import type { SystemConnector } from "./domain/system-connector.js";
import { OfflineConnector } from "./offline/offline-connector.js";

/** What a connector may need from the app, handed in so a test can fake it. */
export interface ConnectorDependencies {
  readonly source: DatasetSource;
}

type Builder = (deps: ConnectorDependencies) => SystemConnector;

/** One builder per source: the adapter of the next step is one more entry. */
const builders: Record<ConnectorSettings["source"], Builder> = {
  synthetic: (deps) => new OfflineConnector(deps.source),
};

/**
 * Builds the connector the settings name. One place chooses, so the app never
 * knows which system is behind the port. Today every source is the offline one.
 */
export class ConnectorFactory {
  create(
    settings: ConnectorSettings,
    deps: ConnectorDependencies,
  ): SystemConnector {
    return builders[settings.source](deps);
  }
}
