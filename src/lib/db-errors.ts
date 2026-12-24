/** Whether `error` is Prisma's unique-constraint violation (P2002): a race lost to another request. Pure. */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
