/**
 * One database transaction across use cases and modules: work run inside `run` commits or rolls
 * back together, and repositories that take part (`PrismaTransactions.client`) join it without
 * any Prisma type crossing a module boundary. Nested `run` calls join the outer transaction.
 * Booking creation (6.2) wraps its insert and the slot hold (scheduling) in one.
 */
export interface UnitOfWork {
  run<T>(work: () => Promise<T>): Promise<T>;
}

export const UNIT_OF_WORK = Symbol('UnitOfWork');
