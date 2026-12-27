import { Global, Module, type DynamicModule } from "@nestjs/common";
import { AppConfig } from "./app-config.js";
import { RunningProcess, type ProcessKind } from "./running-process.js";

/** Makes the one AppConfig, and what this process is, injectable everywhere. Tests pass their own. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(
    config: AppConfig,
    kind: ProcessKind = "script",
  ): DynamicModule {
    return {
      module: ConfigModule,
      providers: [
        { provide: AppConfig, useValue: config },
        { provide: RunningProcess, useValue: new RunningProcess(kind, config) },
      ],
      exports: [AppConfig, RunningProcess],
    };
  }
}
