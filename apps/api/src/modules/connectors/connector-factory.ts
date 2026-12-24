import type { DatasetSource } from "../../common/synthetic-source.js";
import { BusinessCentralConnector } from "./business-central/business-central-connector.js";
import type { ConnectorSettings } from "./connector-settings.js";
import type { SystemConnector } from "./domain/system-connector.js";
import type { ConnectorRuntime } from "./http/connector-runtime.js";
import type { ConnectorLog } from "./http/json-client.js";
import { OfflineConnector } from "./offline/offline-connector.js";

/** What a connector may need from the app, handed in so a test can fake it. */
export interface ConnectorDependencies {
  readonly source: DatasetSource;
  /** The network, the clock, sleep and random. The system's own unless a test hands in its own. */
  readonly runtime?: ConnectorRuntime;
  readonly log?: ConnectorLog;
}

type Builders = {
  readonly [S in ConnectorSettings["source"]]: (
    settings: Extract<ConnectorSettings, { source: S }>,
    deps: ConnectorDependencies,
  ) => SystemConnector;
};

/** One builder per source, so the app never knows which system is behind the port. */
const builders: Builders = {
  synthetic: (_settings, deps) => new OfflineConnector(deps.source),
  "business-central": (settings, deps) =>
    new BusinessCentralConnector(settings.businessCentral, {
      ...(deps.runtime === undefined ? {} : { runtime: deps.runtime }),
      ...(deps.log === undefined ? {} : { log: deps.log }),
    }),
};

/** Builds the connector the settings name. */
export class ConnectorFactory {
  create(
    settings: ConnectorSettings,
    deps: ConnectorDependencies,
  ): SystemConnector {
    switch (settings.source) {
      case "synthetic":
        return builders.synthetic(settings, deps);
      case "business-central":
        return builders["business-central"](settings, deps);
    }
  }
}
