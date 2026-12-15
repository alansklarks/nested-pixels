import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { join } from 'node:path';
import { AppModule } from './app.module.js';
import { corsOrigins } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.useWebSocketAdapter(new IoAdapter(app));
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();

  const origins = corsOrigins(config.get<string>('CORS_ORIGIN'));
  if (origins) {
    app.enableCors({ origin: origins, credentials: true });
  }

  // The built web app sits next to dist/ and is served from the same origin
  // in production; during development Vite proxies to this server instead.
  app.useStaticAssets(join(import.meta.dirname, '..', 'web', 'dist'));

  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port);
  console.log(`Pixel Canvas listening on http://localhost:${port}`);
}

await bootstrap();
