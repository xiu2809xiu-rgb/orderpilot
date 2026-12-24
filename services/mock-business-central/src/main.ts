import {
  createSyntheticDataset,
  todayInSingapore,
} from "@orderpilot/synthetic-data";
import { z } from "zod";
import { createMockServer } from "./server.js";
import { MockStore } from "./store.js";

// The client id and secret are made up and protect nothing: the service is
// reached only over the compose network (the mocks profile).
const env = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8090),
    MOCK_BC_CLIENT_ID: z.string().min(1).default("orderpilot-mock-client"),
    MOCK_BC_CLIENT_SECRET: z
      .string()
      .min(1)
      .default("mock-secret-not-a-real-secret"),
    MOCK_SEED: z.coerce.number().int().optional(),
    MOCK_AS_OF: z.iso.date().default(todayInSingapore()),
  })
  .parse(process.env);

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
