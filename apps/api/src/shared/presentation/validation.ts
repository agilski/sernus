import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';

/** A Standard Schema issue, as Zod reports it. */
interface SchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>;
}

const toPath = (path: SchemaIssue['path']): string =>
  (path ?? []).map((segment) => String(typeof segment === 'object' ? segment.key : segment)).join('.');

/** 400 VALIDATION_FAILED with one `{ path, message }` per problem (ApiError.error.issues). */
export const validationException = (issues: readonly SchemaIssue[]): BadRequestException =>
  new BadRequestException(
    {
      message: 'Request validation failed',
      issues: issues.map((issue) => ({ path: toPath(issue.path), message: issue.message })),
    },
    { errorCode: 'VALIDATION_FAILED' },
  );

/**
 * Global pipe: validates every `@Body({ schema })`, `@Param(name, { schema })` and
 * `@Query({ schema })` with the Zod schemas from @sernus/contracts.
 */
export const createValidationPipe = (): StandardSchemaValidationPipe =>
  new StandardSchemaValidationPipe({ exceptionFactory: (issues) => validationException(issues) });
