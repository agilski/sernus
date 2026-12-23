import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Id, QuoteTermsOptions, SaveQuoteTermsRequest, SendQuoteRequest, SentQuote } from '@sernus/contracts';
import { CurrentMember, MemberCan, type Member } from '../../../shared/presentation/member.js';
import { QuoteTermsUseCase, SendQuoteUseCase } from '../application/quotes.use-case.js';

/** The provider's quotes (P04 Quote builder, 12.2): send or revise a quote, and the terms templates. The Owner or an Admin. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider')
export class ProviderQuotesController {
  constructor(
    private readonly sendQuote: SendQuoteUseCase,
    private readonly terms: QuoteTermsUseCase,
  ) {}

  @ApiOperation({
    summary: 'Send or revise a quote (Owner or Admin)',
    description:
      'Quote requested → Quote sent, or a new revision while Quote sent (the customer sees only the latest). Lines (as on an invoice), the schedule (1–14 days, each with start and end times, ' +
      'within 180 days), an optional 10–50% deposit (of the total, rounded up to Rp 1.000), the terms and an expiry (default 3 days; at most 6 hours before the first day). ' +
      '`busyDates` lists days nobody who takes jobs is free then: a warning, not a refusal.',
  })
  @Post('bookings/:id/quote')
  @MemberCan('send', 'Quote')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Sent', standardSchema: SentQuote })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin sends quotes' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile (details.changedBy.name when known); reload' })
  @ApiResponse({ status: 422, description: 'INVALID_TRANSITION, PROVIDER_SUSPENDED, QUOTE_TOO_LATE, QUOTE_SCHEDULE_INVALID, QUOTE_EXPIRY_INVALID (details.latest), QUOTE_EMPTY, QUOTE_TOO_LARGE' })
  send(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: SendQuoteRequest }) body: SendQuoteRequest): Promise<SentQuote> {
    return this.sendQuote.execute(member, id, body);
  }

  @ApiOperation({ summary: 'Quote terms templates and the saved terms (Owner or Admin)' })
  @Get('quote-terms')
  @MemberCan('create', 'Quote')
  @ApiResponse({ status: 200, description: 'Templates and the business’s saved terms', standardSchema: QuoteTermsOptions })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  options(@CurrentMember() member: Member): Promise<QuoteTermsOptions> {
    return this.terms.options(member);
  }

  @ApiOperation({ summary: 'Replace the business’s saved quote terms (Owner or Admin)' })
  @Put('quote-terms/saved')
  @MemberCan('create', 'Quote')
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Saved', standardSchema: QuoteTermsOptions })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  save(@CurrentMember() member: Member, @Body({ schema: SaveQuoteTermsRequest }) body: SaveQuoteTermsRequest): Promise<QuoteTermsOptions> {
    return this.terms.save(member, body);
  }
}
