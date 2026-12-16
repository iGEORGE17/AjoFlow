import { type INestApplication, ValidationPipe, VersioningType } from "@nestjs/common";
import { ApiResponseInterceptor } from "./common/api-response.interceptor.js";
import { HttpExceptionFilter } from "./common/http-exception.filter.js";

/** Global HTTP setup, shared by bootstrap.ts and the end-to-end tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api");
  app.enableVersioning({
    type: VersioningType.URI,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  const corsOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(",").map((origin) => origin.trim())
    : ["http://localhost:3000", "http://localhost:3001"];

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });
}
