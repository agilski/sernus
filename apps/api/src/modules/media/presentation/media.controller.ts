import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CreateUploadRequest, Id, MediaUpload, MediaView } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { ConfirmUploadUseCase } from '../application/confirm-upload.use-case.js';
import { GetMediaUseCase } from '../application/get-media.use-case.js';
import { RequestUploadUseCase } from '../application/request-upload.use-case.js';

/**
 * Uploads go straight to the bucket: ask for a presigned form, POST the file to it, confirm.
 * Another module then attaches the media id to what it belongs to (a payment, a chat message).
 */
@ApiTags('media')
@ApiBearerAuth()
@AccountKind('customer', 'staff', 'admin')
@Controller('media')
export class MediaController {
  constructor(
    private readonly requestUpload: RequestUploadUseCase,
    private readonly confirmUpload: ConfirmUploadUseCase,
    private readonly getMedia: GetMediaUseCase,
  ) {}

  @ApiOperation({ summary: 'Start an upload: get a presigned form', description: 'Step 1 of 3. Give the purpose, type and exact size; the form accepts only that file, for 10 minutes.' })
  @Post('uploads')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Idempotent()
  @ApiResponse({ status: 201, description: 'A presigned form for this one file, valid 10 minutes', standardSchema: MediaUpload })
  @ApiResponse({ status: 403, description: 'MEDIA_PURPOSE_NOT_ALLOWED: this account kind can’t upload this purpose' })
  upload(@CurrentUser() user: AuthUser, @Body({ schema: CreateUploadRequest }) body: CreateUploadRequest): Promise<MediaUpload> {
    return this.requestUpload.execute(user, body);
  }

  @ApiOperation({ summary: 'Confirm an upload', description: 'Step 3 of 3, after posting the file to the storage. Checks the file; a photo is then cleaned (status processing, then ready), a PDF is ready at once.' })
  @Post(':id/confirm')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Accepted: a photo is processing, a PDF is ready', standardSchema: MediaView })
  @ApiResponse({ status: 422, description: 'UPLOAD_MISSING (not uploaded yet) or UPLOAD_REJECTED (not the file announced; deleted)' })
  confirm(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<MediaView> {
    return this.confirmUpload.execute(user, id);
  }

  @ApiOperation({ summary: 'Get a file with download links', description: 'Links last 1 hour. Only for the uploader, or whoever may see what the file is attached to.' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The file with 1-hour URLs when ready and the caller may open it', standardSchema: MediaView })
  @ApiResponse({ status: 404, description: 'No such file, or not one the caller may see' })
  view(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<MediaView> {
    return this.getMedia.execute(user, id);
  }
}
