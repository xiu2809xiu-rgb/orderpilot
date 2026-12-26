import { todayInSingapore } from "@orderpilot/synthetic-data";
import { z } from "zod";

// The client id and secret are made up and protect nothing: the service is
// reached only over the compose network (the mocks profile).
const schema = (today: string) =>
  z.object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8090),
    MOCK_BC_CLIENT_ID: z.string().min(1).default("orderpilot-mock-client"),
    MOCK_BC_CLIENT_SECRET: z
      .string()
      .min(1)
      .default("mock-secret-not-a-real-secret"),
    MOCK_SEED: z.coerce.number().int().optional(),
    MOCK_AS_OF: z.iso.date().default(today),
  });

export type MockEnv = z.infer<ReturnType<typeof schema>>;

/**
 * The settings of the service, parsed once at start. `today` is the default of
 * `MOCK_AS_OF`: it is read when the service starts and then stays fixed for the
 * whole run, so the data does not shift at midnight.
 */
export function readEnv(
  env: Readonly<Record<string, string | undefined>>,
  today: string = todayInSingapore(),
): MockEnv {
  return schema(today).parse(env);
}
