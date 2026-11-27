import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AccessService } from "./access.service";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";

@Controller("access")
@UseGuards(AuthGuard, RolesGuard(["admin"]))
export class AccessController {
  constructor(private readonly accessService: AccessService) {}

  @Get("users")
  async getUsers() {
    return this.accessService.getUsers();
  }

  @Post("users")
  async createUser(@Body() body: any) {
    return this.accessService.createUser(body);
  }

  @Put("users")
  async updateUser(@Body() body: any) {
    return this.accessService.updateUser(body);
  }

  @Delete("users")
  async deleteUser(@Query("id") id: string) {
    return this.accessService.deleteUser(id);
  }
}
