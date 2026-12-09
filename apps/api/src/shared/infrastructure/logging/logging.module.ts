import type { DynamicModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { LoggerModule } from 'nestjs-pino';
import type { Env } from '../../../config/env.js';
import { requestIdFor } from '../request-context/request-context.js';
import { buildPinoOptions, type ServiceName } from './logger-options.js';

/**
 * nestjs-pino with the shared pino options. In the API, pino-http writes one line per
 * request and binds `requestId` to every log made while handling it.
 */
export const createLoggingModule = (service: ServiceName): DynamicModule =>
  LoggerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) => ({
      pinoHttp: {
        ...buildPinoOptions(
          {
            NODE_ENV: config.get('NODE_ENV'),
            APP_ENV: config.get('APP_ENV', { infer: true }),
            GIT_SHA: config.get('GIT_SHA', { infer: true }),
          },
          service,
        ),
        genReqId: (req: IncomingMessage) => requestIdFor(req),
        customProps: (req: IncomingMessage) => ({ requestId: requestIdFor(req) }),
        customAttributeKeys: { responseTime: 'durationMs' },
        // Path only: query strings can carry personal data.
        serializers: {
          req: (req: IncomingMessage) => ({ method: req.method, url: req.url?.split('?')[0] }),
          res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
        },
      },
    }),
  });
