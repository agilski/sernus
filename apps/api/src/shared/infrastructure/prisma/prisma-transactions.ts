import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { UnitOfWork } from '../../application/unit-of-work.js';
import { PrismaService } from './prisma.service.js';

/**
 * The UnitOfWork on Prisma: the open transaction lives in AsyncLocalStorage, so a repository
 * reads `client` and gets the caller's transaction when there is one, else the plain client.
 */
@Injectable()
export class PrismaTransactions implements UnitOfWork {
  readonly #current = new AsyncLocalStorage<Prisma.TransactionClient>();

  constructor(private readonly prisma: PrismaService) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#current.getStore()) return work();
    return this.prisma.$transaction((tx) => this.#current.run(tx, work));
  }

  /** The open transaction, if any. */
  get transaction(): Prisma.TransactionClient | undefined {
    return this.#current.getStore();
  }

  /** The open transaction, else the plain client. */
  get client(): Prisma.TransactionClient {
    return this.#current.getStore() ?? this.prisma;
  }
}
