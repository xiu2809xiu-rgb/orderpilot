import { describe, expect, it } from "vitest";
import { readEnv } from "./env.js";

describe("the settings of the service", () => {
  it("has a default for every setting, and fixes today's date at the start", () => {
    expect(readEnv({}, "2026-12-24")).toEqual({
      PORT: 8090,
      MOCK_BC_CLIENT_ID: "orderpilot-mock-client",
      MOCK_BC_CLIENT_SECRET: "mock-secret-not-a-real-secret",
      MOCK_AS_OF: "2026-12-24",
    });
  });

  it("takes a valid override of each setting", () => {
    expect(
      readEnv(
        {
          PORT: "9000",
          MOCK_BC_CLIENT_ID: "client",
          MOCK_BC_CLIENT_SECRET: "secret",
          MOCK_SEED: "7",
          MOCK_AS_OF: "2026-01-31",
        },
        "2026-12-24",
      ),
    ).toEqual({
      PORT: 9000,
      MOCK_BC_CLIENT_ID: "client",
      MOCK_BC_CLIENT_SECRET: "secret",
      MOCK_SEED: 7,
      MOCK_AS_OF: "2026-01-31",
    });
  });

  it("refuses a bad date, a port outside 1 to 65535, a seed that is not whole, and empty credentials", () => {
    const refused: Record<string, string>[] = [
      { MOCK_AS_OF: "2026-02-30" },
      { MOCK_AS_OF: "yesterday" },
      { PORT: "0" },
      { PORT: "70000" },
      { PORT: "80.5" },
      { MOCK_SEED: "1.5" },
      { MOCK_BC_CLIENT_ID: "" },
      { MOCK_BC_CLIENT_SECRET: "" },
    ];
    for (const env of refused) {
      expect(() => readEnv(env, "2026-12-24"), JSON.stringify(env)).toThrow();
    }
  });
});
