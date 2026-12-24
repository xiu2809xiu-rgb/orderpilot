import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { readEnv } from "./env.js";
import { createMockServer } from "./server.js";
import { MockStore } from "./store.js";

const env = readEnv(process.env);

const dataset = createSyntheticDataset({
  ...(env.MOCK_SEED === undefined ? {} : { seed: env.MOCK_SEED }),
  referenceDate: env.MOCK_AS_OF,
});
const server = createMockServer({
  store: new MockStore(dataset),
  clientId: env.MOCK_BC_CLIENT_ID,
  clientSecret: env.MOCK_BC_CLIENT_SECRET,
});
server.listen(env.PORT, "0.0.0.0", () => {
  process.stdout.write(
    `${JSON.stringify({ msg: "mock listening", service: "mock-business-central", port: env.PORT, asOf: env.MOCK_AS_OF })}\n`,
  );
});
process.once("SIGTERM", () => server.close());
