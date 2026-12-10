import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { AddressBookRepository } from '../application/ports/address-book.repository.js';
import { AddressBook } from '../domain/address-book.js';

const readBook = async (db: Prisma.TransactionClient, userId: string) =>
  AddressBook.restore(userId, await db.savedAddress.findMany({ where: { userId } }));

@Injectable()
export class PrismaAddressBookRepository implements AddressBookRepository {
  constructor(private readonly prisma: PrismaService) {}

  async read(userId: string) {
    return readBook(this.prisma, userId);
  }

  async change<T>(userId: string, change: (book: AddressBook) => T): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      // Requests for one customer take turns here, so the 10-address limit and the single default hold.
      await tx.$queryRaw`SELECT id FROM identity.users WHERE id = ${userId}::uuid FOR UPDATE`;
      const book = await readBook(tx, userId);
      const result = change(book);
      const { created, updated, deleted } = book.changes();
      await tx.savedAddress.deleteMany({ where: { id: { in: deleted }, userId } });
      // Rows losing the default first: the one-default index is checked per statement.
      for (const row of [...updated].sort((a, b) => Number(a.isDefault) - Number(b.isDefault))) {
        const { id, ...data } = row;
        await tx.savedAddress.update({ where: { id }, data });
      }
      if (created.length) await tx.savedAddress.createMany({ data: created });
      return result;
    });
  }
}
