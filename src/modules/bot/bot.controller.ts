import { Controller, Get, UseGuards } from "@nestjs/common";
import { BotService } from "./bot.service";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";

@Controller("bot")
@UseGuards(AuthGuard, RolesGuard(["admin"]))
export class BotController {
  constructor(private readonly botService: BotService) {}

  @Get("logs")
  async getLogs() {
    return this.botService.getLogs();
  }
}
