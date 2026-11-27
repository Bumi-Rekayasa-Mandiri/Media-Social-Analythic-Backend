import { Controller, Post, UseGuards } from "@nestjs/common";
import { SyncService } from "./sync.service";
import { AuthGuard } from "../../common/guards/auth.guard";

@Controller("sync")
@UseGuards(AuthGuard)
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post("scrape")
  async triggerScrape() {
    return this.syncService.triggerScrape();
  }
}
