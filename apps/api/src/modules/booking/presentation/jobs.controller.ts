import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AddEvidencePhotoRequest, BookingChange, EvidenceNoteRequest, Id, JobEvidence, StartJobRequest } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { JobEvidenceUseCase, StartJobUseCase } from '../application/job-work.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';
const EDIT_REFUSED = 'EVIDENCE_LOCKED (only while On progress; details.status)';
const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });

/** The member on the job (P02): start it and add its work evidence; the team and, from Finished, the customer read it. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller()
export class JobsController {
  constructor(
    private readonly startJob: StartJobUseCase,
    private readonly evidence: JobEvidenceUseCase,
  ) {}

  @ApiOperation({ summary: 'Start the job: On the way → On progress (the member on the job)', description: 'Ends the trip: the app stops sending locations.' })
  @Post('provider/jobs/:id/start')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'On progress', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the member on the job starts it' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'INVALID_TRANSITION (details.status)' })
  start(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: StartJobRequest }) body: StartJobRequest): Promise<BookingChange> {
    return this.startJob.execute(view(member), id, body);
  }

  @ApiOperation({ summary: 'A job’s work evidence (Owner, Admins, or the member on the job)' })
  @Get('provider/jobs/:id/evidence')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Photos in the order added, and the note', standardSchema: JobEvidence })
  @ApiResponse({ status: 404, description: 'No such job of yours in this business' })
  teamEvidence(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<JobEvidence> {
    return this.evidence.forTeam(view(member), id);
  }

  @ApiOperation({
    summary: 'Add a work evidence photo (the member on the job, while On progress)',
    description: 'Upload it first with purpose `work_evidence`. Up to 10; none where the category has photos off. The same photo again changes nothing.',
  })
  @Post('provider/jobs/:id/evidence/photos')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The evidence with the photo', standardSchema: JobEvidence })
  @ApiResponse({ status: 403, description: 'Only the member on the job adds evidence' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 422, description: `${EDIT_REFUSED}, TOO_MANY_PHOTOS, PHOTOS_OFF, INVALID_PHOTO (not their own work_evidence upload, or used elsewhere)` })
  addPhoto(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: AddEvidencePhotoRequest }) body: AddEvidencePhotoRequest): Promise<JobEvidence> {
    return this.evidence.addPhoto(view(member), id, body);
  }

  @ApiOperation({ summary: 'Remove a work evidence photo (the member on the job, while On progress)', description: 'The file is deleted.' })
  @Delete('provider/jobs/:id/evidence/photos/:mediaId')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The evidence without it', standardSchema: JobEvidence })
  @ApiResponse({ status: 403, description: 'Only the member on the job changes evidence' })
  @ApiResponse({ status: 404, description: 'No such booking, or no such photo on it' })
  @ApiResponse({ status: 422, description: EDIT_REFUSED })
  removePhoto(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Param('mediaId', { schema: Id }) mediaId: string): Promise<JobEvidence> {
    return this.evidence.removePhoto(view(member), id, mediaId);
  }

  @ApiOperation({ summary: 'Set or clear the job note for the customer', description: 'The member on the job, while On progress.' })
  @Put('provider/jobs/:id/evidence/note')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The evidence with the note', standardSchema: JobEvidence })
  @ApiResponse({ status: 403, description: 'Only the member on the job changes evidence' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 422, description: EDIT_REFUSED })
  setNote(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: EvidenceNoteRequest }) body: EvidenceNoteRequest): Promise<JobEvidence> {
    return this.evidence.setNote(view(member), id, body);
  }

  @ApiOperation({ summary: 'The work evidence of my booking, from Finished on (customers)' })
  @Get('bookings/:id/evidence')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'Photos and the note', standardSchema: JobEvidence })
  @ApiResponse({ status: 404, description: 'No such booking, or not Finished yet' })
  customerEvidence(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<JobEvidence> {
    return this.evidence.forCustomer(user, id);
  }
}
