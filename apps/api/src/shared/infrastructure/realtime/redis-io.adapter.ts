import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { ServerOptions } from 'socket.io';
import { createRedis } from '../redis/redis.js';

/**
 * Socket.IO adapter backed by Redis so rooms (booking:{id}, user:{id}, org:{id})
 * work across multiple API instances.
 */
export class RedisIoAdapter extends IoAdapter {
  #adapter?: ReturnType<typeof createAdapter>;

  constructor(
    app: INestApplicationContext,
    private readonly redisUrl: string,
  ) {
    super(app);
  }

  connectToRedis(): void {
    const pub = createRedis(this.redisUrl);
    const sub = pub.duplicate();
    this.#adapter = createAdapter(pub, sub);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, options);
    if (this.#adapter) server.adapter(this.#adapter);
    return server;
  }
}
