import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { EvidencePhotoRow, JobEvidenceAdded, JobEvidenceRepository } from '../application/ports/job-evidence.port.js';

/** booking.job_evidence_photos and booking.job_notes. Writes join the caller's unit of work. */
@Injectable()
export class PrismaJobEvidenceRepository implements JobEvidenceRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async lock(bookingId: string) {
    await this.tx.client.$queryRaw`SELECT id FROM booking.bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
  }

  async photos(bookingId: string) {
    return this.tx.client.jobEvidencePhoto.findMany({
      where: { bookingId },
      orderBy: [{ addedAt: 'asc' }, { mediaId: 'asc' }],
      select: { mediaId: true, addedBy: true, addedAt: true },
    });
  }

  async addPhoto(bookingId: string, row: EvidencePhotoRow, event: JobEvidenceAdded) {
    await this.tx.run(async () => {
      await this.tx.client.jobEvidencePhoto.create({ data: { bookingId, ...row } });
      await this.outbox.append(this.tx.client, [event]);
    });
  }

  async removePhoto(bookingId: string, mediaId: string) {
    return (await this.tx.client.jobEvidencePhoto.deleteMany({ where: { bookingId, mediaId } })).count === 1;
  }

  async note(bookingId: string) {
    return (await this.tx.client.jobNote.findUnique({ where: { bookingId } }))?.note ?? null;
  }

  async setNote(bookingId: string, note: string | null, by: string, at: Date) {
    await this.tx.client.jobNote.upsert({
      where: { bookingId },
      create: { bookingId, note, updatedBy: by, updatedAt: at },
      update: { note, updatedBy: by, updatedAt: at },
    });
  }

  async photosRule(bookingId: string) {
    return (await this.tx.client.booking.findUnique({ where: { id: bookingId }, select: { photosRequired: true } }))?.photosRequired ?? null;
  }

  async setPhotosRule(bookingId: string, required: boolean) {
    await this.tx.client.booking.update({ where: { id: bookingId }, data: { photosRequired: required } });
  }
}
