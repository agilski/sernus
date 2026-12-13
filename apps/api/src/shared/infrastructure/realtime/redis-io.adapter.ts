import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { ServerOptions } from 'socket.io';
import { createRedis } from '../redis/redis.js';

/**
 * Socket.IO adapter backed by Redis so rooms (booking:{id}, user:{id}, org:{id}, session:{id})
 * work across multiple API instances, and the worker's emitter reaches them. Browsers may connect
 * only from the same origins as HTTP (`CORS_ORIGINS`); the mobile apps send no origin.
 */
export class RedisIoAdapter extends IoAdapter {
  #adapter?: ReturnType<typeof createAdapter>;

  constructor(
    app: INestApplicationContext,
    private readonly redisUrl: string,
    private readonly corsOrigins: readonly string[],
  ) {
    super(app);
  }

  connectToRedis(): void {
    const pub = createRedis(this.redisUrl);
    const sub = pub.duplicate();
    this.#adapter = createAdapter(pub, sub);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, { ...options, cors: { origin: [...this.corsOrigins], credentials: true } } as ServerOptions);
    if (this.#adapter) server.adapter(this.#adapter);
    return server;
  }
}
