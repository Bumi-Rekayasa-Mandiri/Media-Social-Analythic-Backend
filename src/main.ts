import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import { AppModule } from "./app.module";
import { ApiExceptionFilter } from "./common/filters/api-exception.filter";

process.on("unhandledRejection", (reason) => {
  console.warn("[Process] Unhandled Rejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.warn("[Process] Uncaught Exception:", error);
});

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix("api");
  app.use(cookieParser());

  const corsOriginsRaw = process.env.CORS_ORIGINS;
  if (!corsOriginsRaw) {
    throw new Error("CORS_ORIGINS wajib diisi di file .env");
  }

  const port = Number(process.env.PORT) || 3000;

  const allowedOrigins = Array.from(
    new Set(
      corsOriginsRaw
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    )
  );

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    allowedHeaders: "Content-Type, Accept, Authorization, Cookie",
  });

  app.useGlobalFilters(new ApiExceptionFilter());

  await app.listen(port, "0.0.0.0");
  console.log(`[NestJS] Backend BRM Media Analytics berjalan di port ${port}`);
}

bootstrap();
