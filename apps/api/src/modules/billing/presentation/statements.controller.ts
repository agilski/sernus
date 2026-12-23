import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminRejectStatementProof,
  AdminStatementFilter,
  AdminStatementSummary,
  AdminStatementVersion,
  AdminStatementView,
  Id,
  ProviderStatements,
  StatementView,
  SubmitStatementProofRequest,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { AdminStatementsUseCase, StatementsUseCase } from '../application/statements.js';

const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });
const CONFLICT = 'Changed meanwhile; reload';
const NOT_FOUND = 'No such statement';

/** P12 Admin fees: the business's monthly admin fee statements and their transfer proofs (Owner and Admins). */
@ApiTags('billing')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/statements')
export class StatementsController {
  constructor(private readonly statements: StatementsUseCase) {}

  @ApiOperation({ summary: 'Admin fee statements (Owner or Admin)', description: 'Newest month first, with the banner data for the oldest statement that is overdue or pausing bookings.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The statements', standardSchema: ProviderStatements })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  list(@CurrentMember() member: Member): Promise<ProviderStatements> {
    return this.statements.list(view(member));
  }

  @ApiOperation({ summary: 'An admin fee statement with its lines (Owner or Admin)', description: 'Sernus’s bank account (`payTo`) while something is still to pay.' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The statement', standardSchema: StatementView })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  get(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<StatementView> {
    return this.statements.get(view(member), id);
  }

  @ApiOperation({ summary: 'Send the transfer proof (Owner or Admin)', description: 'An uploaded `payment_proof` of yours. While Sernus checks it, no overdue warning and no pause.' })
  @Post(':id/proof')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Proof sent', standardSchema: StatementView })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'STATEMENT_NOT_DUE, INVALID_PROOF' })
  proof(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: SubmitStatementProofRequest }) body: SubmitStatementProofRequest): Promise<StatementView> {
    return this.statements.submitProof(view(member), id, body);
  }
}

/** S01 Commission: every business's statements; Sernus marks them paid, rejects proofs and reminds (each in the admin log). */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/statements')
export class AdminStatementsController {
  constructor(private readonly statements: AdminStatementsUseCase) {}

  @ApiOperation({ summary: 'List admin fee statements', description: 'Newest month first; filter by `status` and `month` (YYYY-MM).' })
  @Get()
  @ApiResponse({ status: 200, description: 'The statements', standardSchema: AdminStatementSummary.array() })
  list(@Query({ schema: AdminStatementFilter }) query: AdminStatementFilter): Promise<AdminStatementSummary[]> {
    return this.statements.list(query);
  }

  @ApiOperation({ summary: 'An admin fee statement with its lines and proof' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The statement', standardSchema: AdminStatementView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  get(@Param('id', { schema: Id }) id: string): Promise<AdminStatementView> {
    return this.statements.get(id);
  }

  @ApiOperation({ summary: 'Mark a statement paid', description: 'From due, proof sent or overdue. Bookings resume once no statement keeps them paused.' })
  @Post(':id/mark-paid')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Paid', standardSchema: AdminStatementView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'STATEMENT_NOT_DUE' })
  markPaid(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminStatementVersion }) body: AdminStatementVersion): Promise<AdminStatementView> {
    return this.statements.markPaid(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Reject a statement’s proof with a reason', description: 'Back to due, or overdue after the due date (pausing bookings at once from 7 days after it).' })
  @Post(':id/reject-proof')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Rejected', standardSchema: AdminStatementView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_PROOF' })
  rejectProof(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminRejectStatementProof }) body: AdminRejectStatementProof): Promise<AdminStatementView> {
    return this.statements.rejectProof(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Remind the business about a statement', description: 'While due or overdue: the Owner and Admins get a reminder.' })
  @Post(':id/remind')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Reminded', standardSchema: AdminStatementView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'STATEMENT_NOT_DUE' })
  remind(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminStatementVersion }) body: AdminStatementVersion): Promise<AdminStatementView> {
    return this.statements.remind(admin.userId, id, body);
  }
}
