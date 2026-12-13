import { Global, Module } from '@nestjs/common';
import { UNIT_OF_WORK } from '../../application/unit-of-work.js';
import { PrismaTransactions } from './prisma-transactions.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, PrismaTransactions, { provide: UNIT_OF_WORK, useExisting: PrismaTransactions }],
  exports: [PrismaService, PrismaTransactions, UNIT_OF_WORK],
})
export class PrismaModule {}
