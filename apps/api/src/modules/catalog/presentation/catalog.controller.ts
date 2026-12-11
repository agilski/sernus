import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Area, Category } from '@sernus/contracts';
import { z } from 'zod';
import { Public } from '../../../shared/presentation/auth.js';
import { ListAreasUseCase, ListCategoriesUseCase } from '../application/list-catalog.use-case.js';

/** Sernus changes these rarely: clients and CDNs may keep them 5 minutes. */
const CACHE_5_MIN = 'public, max-age=300';

/** Categories and areas, for everyone (logged in or not): the home tiles, filters and setup step 1. */
@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(
    private readonly listCategories: ListCategoriesUseCase,
    private readonly listAreas: ListAreasUseCase,
  ) {}

  @ApiOperation({ summary: 'List categories with their rules' })
  @Get('categories')
  @Public()
  @Header('Cache-Control', CACHE_5_MIN)
  @ApiResponse({ status: 200, description: 'Every category with its rules, in display order', standardSchema: z.array(Category) })
  categories(): Promise<Category[]> {
    return this.listCategories.execute();
  }

  @ApiOperation({ summary: 'List cities (live and coming soon)' })
  @Get('areas')
  @Public()
  @Header('Cache-Control', CACHE_5_MIN)
  @ApiResponse({ status: 200, description: 'Visible areas (live or coming soon), in display order', standardSchema: z.array(Area) })
  areas(): Promise<Area[]> {
    return this.listAreas.execute();
  }
}
