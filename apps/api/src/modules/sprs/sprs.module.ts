import { Module } from "@nestjs/common";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { SprDirectoryModule } from "./directory/spr-directory.module.js";
import { SprsController } from "./sprs.controller.js";
import { SprsService } from "./sprs.service.js";

/** Area 1: every stock purchase requisition in one list, read-only. */
@Module({
  imports: [SprDirectoryModule, MasterDataModule],
  controllers: [SprsController],
  providers: [SprsService],
})
export class SprsModule {}
