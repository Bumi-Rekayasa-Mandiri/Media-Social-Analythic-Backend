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
  const frontendUrl = process.env.FRONTEND_URL;
  const port = process.env.PORT;

  if (!corsOriginsRaw || !frontendUrl || !port) {
    throw new Error("CORS_ORIGINS, FRONTEND_URL, dan PORT wajib diisi di file .env");
  }

  const allowedOrigins = Array.from(
    new Set([
      ...corsOriginsRaw.split(",").map((o) => o.trim()).filter(Boolean),
      frontendUrl.trim(),
    ])
  );

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    allowedHeaders: "Content-Type, Accept, Authorization, Cookie",
  });

  app.useGlobalFilters(new ApiExceptionFilter());

  await app.listen(port);
  console.log(`[NestJS] Backend BRM Media Analytics berjalan di http://localhost:${port}/api`);
}

bootstrap();
