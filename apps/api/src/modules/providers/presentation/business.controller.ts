import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProviderBusiness, SetupChecklist } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { GetBusinessUseCase, GetSetupChecklistUseCase, StartBusinessUseCase } from '../application/business.use-case.js';
import { SubmitForReviewUseCase } from '../application/review.use-case.js';

/** The caller's own provider business: start it (Owner sign-up), read it, its setup checklist, and submit it for review. */
@ApiTags('provider')
@ApiBearerAuth()
@Controller('provider')
export class BusinessController {
  constructor(
    private readonly startBusiness: StartBusinessUseCase,
    private readonly getBusiness: GetBusinessUseCase,
    private readonly getSetup: GetSetupChecklistUseCase,
    private readonly submitForReview: SubmitForReviewUseCase,
  ) {}

  @ApiOperation({ summary: 'Start a business as its Owner', description: 'Creates a draft business with the caller as Owner. Called once, right after an Owner verifies the phone at sign-up.' })
  @Post('business')
  @AccountKind('staff')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'A draft business with the caller as its Owner', standardSchema: ProviderBusiness })
  @ApiResponse({ status: 422, description: 'ALREADY_IN_TEAM: this staff account is already in a provider team' })
  start(@CurrentUser() user: AuthUser): Promise<ProviderBusiness> {
    return this.startBusiness.execute(user);
  }

  @ApiOperation({ summary: 'Get my business and my role in it' })
  @Get('business')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The business the caller is a member of, with their role', standardSchema: ProviderBusiness })
  @ApiResponse({ status: 403, description: 'NOT_A_MEMBER: this staff account is in no team' })
  business(@CurrentMember() member: Member): Promise<ProviderBusiness> {
    return this.getBusiness.execute(member);
  }

  @ApiOperation({ summary: 'Get the setup checklist (Owner and Admins)', description: 'The 9 setup steps, each done when its data exists; steps 1 to 5 are needed to submit for review.' })
  @Get('setup')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The 9 setup steps and whether it can be submitted for review', standardSchema: SetupChecklist })
  @ApiResponse({ status: 403, description: 'Operators don’t see the setup checklist' })
  setup(@CurrentMember() member: Member): Promise<SetupChecklist> {
    return this.getSetup.execute(member);
  }

  @ApiOperation({ summary: 'Submit the business for Sernus review (Owner)', description: 'Needs steps 1 to 5. Nothing can be edited while Sernus reviews it.' })
  @Post('setup/submit')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'In review: nothing can change until Sernus decides', standardSchema: SetupChecklist })
  @ApiResponse({ status: 403, description: 'Only the Owner submits' })
  @ApiResponse({ status: 422, description: 'SETUP_INCOMPLETE (steps 1 to 5), SUBMIT_NOT_ALLOWED (not a draft or changes requested)' })
  submit(@CurrentMember() member: Member): Promise<SetupChecklist> {
    return this.submitForReview.execute(member);
  }
}
