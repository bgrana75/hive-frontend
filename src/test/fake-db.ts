/**
 * A tiny in-memory stand-in for the Prisma client, for unit tests of DAL code that uses plain model
 * methods (create, upsert, findFirst, findUnique, findMany, count, update, updateMany, deleteMany). Supports
 * the `where` shapes the DAL uses: equality (null included), `{ gt | gte | lt | lte }` on dates, and
 * `OR`; `findMany` honours a one-field `orderBy` and `take`. Unique columns (`unique`) refuse a duplicate with Prisma's P2002, as the database does;
 * `autoId` numbers rows as an identity column does.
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

/** The error Prisma throws for a unique-constraint violation. */
export class FakeUniqueViolation extends Error {
  readonly code = "P2002";
}

function fakeModel(defaults: () => Row = () => ({}), { unique = [], autoId = false }: { unique?: string[]; autoId?: boolean } = {}) {
  const rows: Row[] = [];
  let nextId = BigInt(1);
  const checkUnique = (row: Row, except?: Row) => {
    for (const field of unique) {
      const value = row[field];
      if (value === null || value === undefined) continue;
      if (rows.some((other) => other !== except && other[field] === value)) throw new FakeUniqueViolation(`unique ${field}`);
    }
  };
  const create = async ({ data }: { data: Row }) => {
    const row = { ...defaults(), ...(autoId ? { id: nextId++ } : {}), ...data };
    checkUnique(row);
    rows.push(row);
    return { ...row };
  };
  return {
    rows,
    create,
    async upsert({ where, create: createData, update }: { where: Where; create: Row; update: Row }) {
      const row = rows.find((candidate) => matches(candidate, where));
      if (!row) return create({ data: createData });
      checkUnique({ ...row, ...update }, row);
      Object.assign(row, update);
      return { ...row };
    },
    async update({ where, data }: { where: Where; data: Row }) {
      const row = rows.find((candidate) => matches(candidate, where));
      if (!row) throw new Error("fake-db: record to update not found");
      Object.assign(row, data);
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
    async findMany({ where, orderBy, take }: { where?: Where; orderBy?: Record<string, "asc" | "desc">; take?: number } = {}) {
      const found = rows.filter((candidate) => matches(candidate, where)).map((row) => ({ ...row }));
      const [field, direction] = Object.entries(orderBy ?? {})[0] ?? [];
      if (field) {
        const sign = direction === "desc" ? -1 : 1;
        found.sort((a, b) => ((comparable(a[field]) as number) > (comparable(b[field]) as number) ? sign : (comparable(a[field]) as number) < (comparable(b[field]) as number) ? -sign : 0));
      }
      return take === undefined ? found : found.slice(0, take);
    },
    async count({ where }: { where?: Where } = {}) {
      return rows.filter((candidate) => matches(candidate, where)).length;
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
    session: fakeModel(() => ({ previousId: null, provider: null, account: null, googleSub: null })),
    googleIdentity: fakeModel(() => ({}), { unique: ["sub"] }),
    accountLink: fakeModel(() => ({}), { unique: ["googleSub", "account", "emailNormalised"] }),
    signingAudit: fakeModel(() => ({ reason: null, txId: null }), { autoId: true }),
    authChallenge: fakeModel(() => ({ subject: null, usedAt: null })),
    pendingLike: fakeModel(),
    like: fakeModel(),
    postDraft: fakeModel(() => ({ createdAt: new Date() })),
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
