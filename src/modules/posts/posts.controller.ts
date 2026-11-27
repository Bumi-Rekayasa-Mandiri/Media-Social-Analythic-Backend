import { Controller, Get, Res, UseGuards } from "@nestjs/common";
import { Response } from "express";
import { PostsService } from "./posts.service";
import { AuthGuard } from "../../common/guards/auth.guard";

@Controller("posts")
@UseGuards(AuthGuard)
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Get()
  async getPosts() {
    return this.postsService.findAll();
  }

  @Get("export")
  async exportPosts(@Res() res: Response) {
    const buffer = await this.postsService.generateExcel();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Data_Postingan_Instagram_BRM.xlsx"'
    );
    res.status(200).send(buffer);
  }

  @Get("export-excel")
  async exportPostsExcel(@Res() res: Response) {
    const buffer = await this.postsService.generateExcel();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Data_Postingan_Instagram_BRM.xlsx"'
    );
    res.status(200).send(buffer);
  }

  @Get("export-csv")
  async exportPostsCsv(@Res() res: Response) {
    const csvData = await this.postsService.generateCsv();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="Data_Postingan_Instagram_BRM.csv"');
    res.status(200).send(csvData);
  }
}
