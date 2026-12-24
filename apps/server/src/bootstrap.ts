import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";

async function bootstrap() {
  // rawBody: Paystack webhooks are signed over the exact bytes sent.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
}

void bootstrap();
