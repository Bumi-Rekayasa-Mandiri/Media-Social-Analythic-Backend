import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import * as path from "path";
import { DatabaseModule } from "./database/database.module";
import { PostsModule } from "./modules/posts/posts.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { BotModule } from "./modules/bot/bot.module";
import { SyncModule } from "./modules/sync/sync.module";
import { AccessModule } from "./modules/access/access.module";
import { AuthModule } from "./modules/auth/auth.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), "backend/.env"),
        path.resolve(process.cwd(), ".env"),
        path.resolve(__dirname, "../../.env"),
        path.resolve(__dirname, "../.env"),
        ".env",
        "backend/.env",
        "../.env",
      ],
    }),
    DatabaseModule,
    PostsModule,
    AnalyticsModule,
    BotModule,
    SyncModule,
    AccessModule,
    AuthModule,
  ],
})
export class AppModule {}
