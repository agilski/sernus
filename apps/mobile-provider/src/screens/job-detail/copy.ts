/** Job detail copy. Moves to packages/i18n translation keys once that package exists. */
export const jobDetailCopy = {
  title: (id: string) => `Job ${id}`,
  invalidId: "This job link isn't valid.",
} as const;
