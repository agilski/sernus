import { Injectable } from '@nestjs/common';
import { MediaContentType } from '@sernus/contracts';
import type { MediaFile as MediaRow } from '../../../generated/prisma/client.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { MediaExpectation, MediaRepository } from '../application/ports/media.repository.js';
import { MediaFile } from '../domain/media-file.js';

const toMedia = (row: MediaRow): MediaFile =>
  MediaFile.restore({
    id: row.id,
    ownerId: row.ownerId,
    purpose: row.purpose,
    status: row.status,
    contentType: MediaContentType.parse(row.contentType),
    size: row.size,
    objectKey: row.objectKey,
    thumbnailKey: row.thumbnailKey,
    subject: row.subjectType && row.subjectId ? { type: row.subjectType, id: row.subjectId } : null,
    createdAt: row.createdAt,
    confirmedAt: row.confirmedAt,
    readyAt: row.readyAt,
  });

const columns = (media: MediaFile) => ({
  status: media.status,
  contentType: media.contentType,
  size: media.size,
  objectKey: media.objectKey,
  thumbnailKey: media.thumbnailKey,
  subjectType: media.subject?.type ?? null,
  subjectId: media.subject?.id ?? null,
  confirmedAt: media.confirmedAt,
  readyAt: media.readyAt,
});

@Injectable()
export class PrismaMediaRepository implements MediaRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
    private readonly tx: PrismaTransactions,
  ) {}

  async add(media: MediaFile) {
    await this.prisma.mediaFile.create({
      data: { id: media.id, ownerId: media.ownerId, purpose: media.purpose, createdAt: media.createdAt, ...columns(media) },
    });
  }

  async get(id: string) {
    const row = await this.tx.client.mediaFile.findUnique({ where: { id } });
    return row ? toMedia(row) : null;
  }

  async getMany(ids: readonly string[]) {
    if (ids.length === 0) return [];
    return (await this.prisma.mediaFile.findMany({ where: { id: { in: [...ids] } } })).map(toMedia);
  }

  async ofSubjects(subjectType: string, subjectIds: readonly string[]) {
    if (subjectIds.length === 0) return [];
    const rows = await this.prisma.mediaFile.findMany({ where: { subjectType, subjectId: { in: [...subjectIds] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(toMedia);
  }

  /** Joins the caller's unit of work (a booking attaching its photo), else runs on its own. */
  async save(media: MediaFile, expected: MediaExpectation) {
    return this.tx.run(async () => {
      const tx = this.tx.client;
      // Conditional: a concurrent confirm, worker run or attach moved it first.
      const { count } = await tx.mediaFile.updateMany({ where: { id: media.id, status: expected.status, ...(expected.subjectId !== undefined && { subjectId: expected.subjectId }) }, data: columns(media) });
      if (count === 0) return false;
      await this.outbox.append(tx, media.pullEvents());
      return true;
    });
  }

  async findAbandoned({ staleBefore, unusedBefore, limit }: { staleBefore: Date; unusedBefore: Date; limit: number }) {
    const rows = await this.prisma.mediaFile.findMany({
      where: {
        OR: [
          { status: { in: ['pending', 'rejected'] }, createdAt: { lt: staleBefore } },
          { status: 'ready', subjectId: null, createdAt: { lt: unusedBefore } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(toMedia);
  }

  async remove(id: string) {
    await this.prisma.mediaFile.deleteMany({ where: { id } });
  }

  async removeIfUnused(media: MediaFile) {
    const { count } = await this.prisma.mediaFile.deleteMany({ where: { id: media.id, status: media.status, subjectId: null } });
    return count === 1;
  }
}
