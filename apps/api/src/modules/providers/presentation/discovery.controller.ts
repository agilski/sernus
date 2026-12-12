import { Controller, Delete, Get, HttpCode, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AvailabilityQuery,
  Id,
  ProviderAvailability,
  ProviderCard,
  ProviderProfileQuery,
  ProviderSearchQuery,
  ProviderSearchResult,
  ProviderSuggestions,
  PublicProviderProfile,
  SavedProvidersQuery,
  SuggestionsQuery,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, OptionalUser, PublicWithUser, type AuthUser } from '../../../shared/presentation/auth.js';
import {
  GetAvailabilityUseCase,
  GetPublicProfileUseCase,
  ListSavedProvidersUseCase,
  SaveProviderUseCase,
  SearchProvidersUseCase,
  SuggestProvidersUseCase,
} from '../application/discovery.use-case.js';

const ADDRESS_404 = 'No such provider (not live, or never was), or `addressId` isn’t one of your saved addresses';

/**
 * What customers see of providers (C01, C02): search, suggestions, profiles and saved providers.
 * Browsing is open; a customer's token adds distance from their saved address and the hearts.
 */
@ApiTags('discovery')
@Controller('providers')
export class DiscoveryController {
  constructor(
    private readonly searchProviders: SearchProvidersUseCase,
    private readonly suggestProviders: SuggestProvidersUseCase,
    private readonly getProfile: GetPublicProfileUseCase,
    private readonly saveProvider: SaveProviderUseCase,
    private readonly listSaved: ListSavedProvidersUseCase,
    private readonly getAvailability: GetAvailabilityUseCase,
  ) {}

  @ApiOperation({
    summary: 'Search live providers',
    description:
      'Filters by category, cities served (`areaIds`, a comma list) and text (provider name, service title or category name). With `addressId` (a logged-in customer’s saved address) the nearest come first and cards show the distance; otherwise A–Z by name. 20 a page. Availability orders the results without hiding any: providers with a free Book now slot in the window (`when`: today, tomorrow, weekend or a date, on each provider’s calendar; else the next 7 days; within `timeOfDay`) first, then quote-only, then full. `sort=earliest` (the default with `when`) puts the earliest free slot first.',
  })
  @Get()
  @PublicWithUser()
  @ApiResponse({ status: 200, description: 'A page of provider cards', standardSchema: ProviderSearchResult })
  @ApiResponse({ status: 404, description: '`addressId` isn’t one of your saved addresses' })
  search(@OptionalUser() viewer: AuthUser | null, @Query({ schema: ProviderSearchQuery }) query: ProviderSearchQuery): Promise<ProviderSearchResult> {
    return this.searchProviders.execute(viewer, query);
  }

  @ApiOperation({ summary: 'Suggestions while typing a search', description: 'Categories, service titles and provider names containing the text; 5 of each at most, live providers only. Recent searches stay on the device.' })
  @Get('suggestions')
  @PublicWithUser()
  @ApiResponse({ status: 200, description: 'Suggestions', standardSchema: ProviderSuggestions })
  suggestions(@Query({ schema: SuggestionsQuery }) query: SuggestionsQuery): Promise<ProviderSuggestions> {
    return this.suggestProviders.execute(query);
  }

  @ApiOperation({ summary: 'List my saved providers (customers)', description: 'Newest saved first. Providers that are no longer live are left out (and come back if they are live again).' })
  @Get('saved')
  @AccountKind('customer')
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'Saved providers as cards', standardSchema: ProviderCard.array() })
  @ApiResponse({ status: 404, description: '`addressId` isn’t one of your saved addresses' })
  saved(@CurrentUser() user: AuthUser, @Query({ schema: SavedProvidersQuery }) query: SavedProvidersQuery): Promise<ProviderCard[]> {
    return this.listSaved.execute(user, query);
  }

  @ApiOperation({
    summary: 'Get a provider’s public profile',
    description: 'Active services, photos (links last an hour), turned-on links. With `addressId`: the distance, and `servesAddress` (false: Book now is blocked, Ask a question stays).',
  })
  @Get(':id')
  @PublicWithUser()
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: PublicProviderProfile })
  @ApiResponse({ status: 404, description: ADDRESS_404 })
  profile(
    @OptionalUser() viewer: AuthUser | null,
    @Param('id', { schema: Id }) id: string,
    @Query({ schema: ProviderProfileQuery }) query: ProviderProfileQuery,
  ): Promise<PublicProviderProfile> {
    return this.getProfile.execute(viewer, id, query);
  }

  @ApiOperation({
    summary: 'Get a provider’s free slots by day (booking form)',
    description: 'From `from` (default: today on the provider’s calendar) for `days` days (1–30). Slots start hourly from opening, at least 2 hours from now and within 30 days; a slot is free while a member who takes jobs is free. Closed dates come with their reason.',
  })
  @Get(':id/availability')
  @PublicWithUser()
  @ApiResponse({ status: 200, description: 'Days with free slots', standardSchema: ProviderAvailability })
  @ApiResponse({ status: 404, description: 'No such live provider' })
  availability(@Param('id', { schema: Id }) id: string, @Query({ schema: AvailabilityQuery }) query: AvailabilityQuery): Promise<ProviderAvailability> {
    return this.getAvailability.execute(id, query);
  }

  @ApiOperation({ summary: 'Save a provider (the heart; customers)', description: 'Saving one already saved changes nothing.' })
  @Put(':id/saved')
  @AccountKind('customer')
  @ApiBearerAuth()
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Saved' })
  @ApiResponse({ status: 404, description: 'No such live provider' })
  async save(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.saveProvider.save(user, id);
  }

  @ApiOperation({ summary: 'Unsave a provider (customers)', description: 'Unsaving one that isn’t saved changes nothing.' })
  @Delete(':id/saved')
  @AccountKind('customer')
  @ApiBearerAuth()
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Not saved' })
  async unsave(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.saveProvider.unsave(user, id);
  }
}
