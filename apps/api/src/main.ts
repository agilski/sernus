import { initObservability } from './instrument.js';
import { Logger as NestLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';
import { RedisIoAdapter } from './shared/infrastructure/realtime/redis-io.adapter.js';

initObservability('api');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  // Trust one proxy hop for req.ip and req.protocol. Rate limits key on CLIENT_IP_HEADER instead:
  // behind Railway req.ip changes from request to request (checked on staging 2026-12-09).
  app.set('trust proxy', 1);
  app.useLogger(app.get(Logger));
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.use(helmet());
  app.enableCors({ origin: config.get('CORS_ORIGINS').split(','), credentials: true });
  app.enableShutdownHooks();

  const ioAdapter = new RedisIoAdapter(app, config.get('REDIS_URL'));
  ioAdapter.connectToRedis();
  app.useWebSocketAdapter(ioAdapter);

  // OpenAPI spec at /docs-json feeds packages/api-client.
  const openApi = new DocumentBuilder()
    .setTitle('Sernus API')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi));

  const port = config.get('PORT');
  await app.listen(port);
  NestLogger.log(`Sernus API listening on :${port}`, 'Bootstrap');
}
await bootstrap();
