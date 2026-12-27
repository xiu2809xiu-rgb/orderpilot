import { randomUUID } from "node:crypto";
import type { INestApplicationContext } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AppModule } from "../../src/app.module.js";
import { nestOptions } from "../../src/bootstrap/nest-options.js";
import { PrismaService } from "../../src/database/prisma.service.js";
import { ConnectorError } from "../../src/modules/connectors/domain/system-connector.js";
import type { SystemConnector } from "../../src/modules/connectors/domain/system-connector.js";
import type {
  WritableConnector,
  WriteResult,
} from "../../src/modules/connectors/domain/writable-connector.js";
import { SYSTEM_CONNECTOR } from "../../src/modules/connectors/system-connector.token.js";
import type { ApprovedWrite } from "../../src/modules/connectors/writes/domain/approved-write.js";
import type { CustomerCreate } from "../../src/modules/connectors/writes/domain/write-command.js";
import type {
  WriteActor,
  WriteRequestInfo,
} from "../../src/modules/connectors/writes/write-types.js";
import { testConfig } from "./reset.js";

/** A connector that records what it was asked to write and answers as a test says. */
export class FakeWritableConnector implements WritableConnector {
  readonly id = "business-central";
  readonly label = "Mock Business Central (Synthetic demo data)";
  readonly mock = true;
  readonly stockBasis = "all-open-lines" as const;
  readonly writable = true;
  readonly grants: ApprovedWrite[] = [];
  /** Called inside `write`, so a test can look at what is committed at that moment. */
  during: () => Promise<void> = () => Promise.resolve();
  answer: () => Promise<WriteResult> = () =>
    Promise.resolve({
      reference: { kind: "customer", number: "C-0065" },
      steps: 1,
    });

  supports(): boolean {
    return true;
  }
  read(): Promise<never> {
    return Promise.reject(new ConnectorError("unsupported", false));
  }
  readTogether(): Promise<never> {
    return Promise.reject(new ConnectorError("unsupported", false));
  }
  health(): Promise<never> {
    return Promise.reject(new ConnectorError("unsupported", false));
  }
  async write(grant: ApprovedWrite): Promise<WriteResult> {
    this.grants.push(grant);
    await this.during();
    return this.answer();
  }
}

export interface WritesContext {
  readonly app: INestApplicationContext;
  readonly prisma: PrismaService;
  close(): Promise<void>;
}

/** The whole app, with the connector swapped for a fake (or the real offline one when none is given). */
export async function createWritesContext(
  connector?: SystemConnector,
): Promise<WritesContext> {
  let builder = Test.createTestingModule({
    imports: [AppModule.register(testConfig(), "script")],
  });
  if (connector !== undefined) {
    builder = builder.overrideProvider(SYSTEM_CONNECTOR).useValue(connector);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(nestOptions({ logger: false }));
  await app.init();
  return {
    app,
    prisma: app.get(PrismaService),
    close: () => app.close(),
  };
}

export const person = (role: WriteActor["role"]): WriteActor => ({
  id: randomUUID(),
  role,
});

export const info = (): WriteRequestInfo => ({
  ip: "127.0.0.1",
  traceId: `trace-${randomUUID()}`,
});

export const allow = (): Promise<void> => Promise.resolve();

export const customerCommand: CustomerCreate = {
  operation: "customer.create",
  displayName: "Write Test Trading Pte Ltd",
  addressLine1: "1 Example Road",
  country: "SG",
};
