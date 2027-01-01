import { Module } from "@nestjs/common";
import { syntheticSourceProvider } from "../../../common/synthetic-source.js";
import { OrderStatusModule } from "../../workflows/order-status.module.js";
import { SprRepository } from "../spr.repository.js";
import { SprDirectory } from "./spr-directory.js";
import { SprStandings } from "./spr-standings.js";

/**
 * The one answer for every SPR, sample or stored. It imports no feature that
 * leads back to master data, because the item page asks it too: as with the
 * order directory, one module for both would be a cycle. `DatabaseModule` is
 * global.
 */
@Module({
  imports: [OrderStatusModule],
  providers: [
    syntheticSourceProvider,
    SprRepository,
    SprStandings,
    SprDirectory,
  ],
  exports: [SprDirectory, SprRepository],
})
export class SprDirectoryModule {}
