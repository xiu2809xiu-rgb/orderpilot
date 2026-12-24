import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import { ConnectorFactory } from "../connector-factory.js";
import { RECORD_KINDS } from "../domain/system-connector.js";
import {
  APP_OWNED_KINDS,
  SOURCE_OF_CONNECTOR,
  kindsOf,
} from "./connector-catalogue.js";

describe("the connector catalogue", () => {
  it("has a source for every connector the factory builds", () => {
    const factory = new ConnectorFactory();
    const source = () => createSyntheticDataset();
    const built = [
      factory.create({ source: "synthetic" }, { source }),
      factory.create(
        {
          source: "business-central",
          businessCentral: {
            apiUrl: "http://127.0.0.1:1/api/v2.0",
            tokenUrl: "http://127.0.0.1:1/token",
            scope: "s",
            company: "SPECTRA-MOCK",
            clientId: "id",
            clientSecret: new Secret("made-up-secret"),
            timeoutMs: 500,
            maxAttempts: 1,
            operationDeadlineMs: 1000,
            maxRows: 1000,
            cacheSeconds: 0,
            mock: true,
          },
        },
        { source },
      ),
    ];
    expect(built.map((c) => SOURCE_OF_CONNECTOR[c.id])).toEqual([
      "synthetic",
      "business-central",
    ]);
  });

  it("marks the five record kinds as the connector's with Business Central and everything synthetic offline", () => {
    const all = () => true;
    const bc = kindsOf("business-central", all);
    expect(bc).toHaveLength(RECORD_KINDS.length + APP_OWNED_KINDS.length);
    expect(
      bc.filter((k) => k.owner === "connector").map((k) => k.kind),
    ).toEqual([...RECORD_KINDS]);
    expect(
      bc.filter((k) => k.owner === "synthetic").map((k) => k.kind),
    ).toEqual([...APP_OWNED_KINDS]);
    expect(
      kindsOf("synthetic", all).every((k) => k.owner === "synthetic"),
    ).toBe(true);
  });
});
