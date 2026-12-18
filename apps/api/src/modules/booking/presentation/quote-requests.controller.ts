import { Body, Controller, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CreateQuoteRequest, CustomerBooking, EditQuoteBriefRequest, Id } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { EditQuoteBriefUseCase, RequestQuoteUseCase } from '../application/request-quote.use-case.js';

const BRIEF_REFUSALS =
  'QUOTE_DATE_NOT_OFFERED (within 6 hours, sooner than the service’s minimum notice or past 180 days), BRIEF_INVALID (details.problems), FILE_INVALID, OUT_OF_AREA';

/** A customer's quote requests (C06 Quote Request / Form, 12.1). Withdraw with POST /bookings/:id/cancel. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller()
export class QuoteRequestsController {
  constructor(
    private readonly requestQuote: RequestQuoteUseCase,
    private readonly editBrief: EditQuoteBriefUseCase,
  ) {}

  @ApiOperation({
    summary: 'Request a Quote from a provider (customers)',
    description:
      'Give `serviceId` for one of the provider’s quote services, or `projectName` for a custom request. The brief: a start date and days in a row (provider’s calendar), the address, an optional budget, notes, ' +
      'answers to the category’s questions and up to 5 uploaded `brief_file`s. It waits as Quote requested (no time held) until the provider sends a quote or declines; it auto-cancels 6 hours before the first date (`confirmBy`).',
  })
  @Post('quote-requests')
  @AccountKind('customer')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Quote requested', standardSchema: CustomerBooking })
  @ApiResponse({ status: 403, description: 'CUSTOMER_BANNED' })
  @ApiResponse({ status: 404, description: 'Service, provider or saved address not found' })
  @ApiResponse({ status: 422, description: `${BRIEF_REFUSALS}, SERVICE_UNAVAILABLE, ONGOING_SERVICE (details.bookingId)` })
  request(@CurrentUser() user: AuthUser, @Body({ schema: CreateQuoteRequest }) body: CreateQuoteRequest): Promise<CustomerBooking> {
    return this.requestQuote.execute(user, body);
  }

  @ApiOperation({
    summary: 'Edit my quote request’s brief (customers)',
    description: 'The whole brief again, while Quote requested. New dates restart the auto-cancel and reminder; files left out are deleted. `projectName` renames a custom request only.',
  })
  @Put('bookings/:id/brief')
  @AccountKind('customer')
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Edited', standardSchema: CustomerBooking })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile (details.changedBy.name when known); reload' })
  @ApiResponse({ status: 422, description: `BRIEF_LOCKED (a quote was sent, or it ended), PROJECT_NAME_NOT_ALLOWED, ${BRIEF_REFUSALS}` })
  edit(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: EditQuoteBriefRequest }) body: EditQuoteBriefRequest): Promise<CustomerBooking> {
    return this.editBrief.execute(user, id, body);
  }
}
