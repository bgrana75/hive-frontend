/**
 * A tiny in-memory stand-in for the Prisma client, for unit tests of DAL code that uses plain model
 * methods (create, findFirst, findUnique, findMany, updateMany, deleteMany). Supports the `where`
 * shapes the DAL uses: equality (null included), `{ gt | gte | lt | lte }` on dates, and `OR`.
 * Raw SQL is not supported; DAL functions built on `$queryRaw` are covered by integration tests.
 */

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : value);

function matches(row: Row, where: Where | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([field, condition]) => {
    if (field === "OR") return (condition as Where[]).some((branch) => matches(row, branch));
    const value = comparable(row[field]);
    if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
      const ops = condition as Record<string, unknown>;
      return Object.entries(ops).every(([op, operand]) => {
        const target = comparable(operand) as number;
        const actual = value as number;
        if (value === null || value === undefined) return false;
        if (op === "gt") return actual > target;
        if (op === "gte") return actual >= target;
        if (op === "lt") return actual < target;
        if (op === "lte") return actual <= target;
        throw new Error(`fake-db: unsupported operator ${op}`);
      });
    }
    return value === comparable(condition ?? null) || (value === undefined && condition === null);
  });
}

function fakeModel(defaults: () => Row = () => ({})) {
  const rows: Row[] = [];
  return {
    rows,
    async create({ data }: { data: Row }) {
      const row = { ...defaults(), ...data };
      rows.push(row);
      return { ...row };
    },
    async findFirst({ where }: { where?: Where } = {}) {
      const row = rows.find((candidate) => matches(candidate, where));
      return row ? { ...row } : null;
    },
    async findUnique({ where }: { where: Where }) {
      const row = rows.find((candidate) => matches(candidate, where));
      return row ? { ...row } : null;
    },
    async findMany({ where }: { where?: Where } = {}) {
      return rows.filter((candidate) => matches(candidate, where)).map((row) => ({ ...row }));
    },
    async updateMany({ where, data }: { where?: Where; data: Row }) {
      const hit = rows.filter((candidate) => matches(candidate, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    },
    async deleteMany({ where }: { where?: Where } = {}) {
      const keep = rows.filter((candidate) => !matches(candidate, where));
      const count = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return { count };
    },
  };
}

export function createFakeDb() {
  return {
    session: fakeModel(() => ({ previousId: null, provider: null })),
    authChallenge: fakeModel(() => ({ subject: null, usedAt: null })),
    pendingLike: fakeModel(),
    like: fakeModel(),
  };
}

export type FakeDb = ReturnType<typeof createFakeDb>;

/** A cookie jar and header map standing in for `next/headers` in a test. */
export function createFakeRequest(initialHeaders: Record<string, string> = {}) {
  const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
  const headerMap = new Map(Object.entries(initialHeaders));
  return {
    jar,
    headerMap,
    cookies: async () => ({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
      set: (name: string, value: string, options?: Record<string, unknown>) => void jar.set(name, { value, options }),
      delete: (name: string) => void jar.delete(name),
    }),
    headers: async () => ({ get: (name: string) => headerMap.get(name.toLowerCase()) ?? null }),
  };
}
