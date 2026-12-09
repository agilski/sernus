/** Makes 6-digit verification codes. */
export interface CodeGenerator {
  generate(): string;
}

export const CODE_GENERATOR = Symbol('CodeGenerator');
