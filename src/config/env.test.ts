import { describe, expect, it } from "vitest";

import { DEFAULT_HIVE_RPC_NODES, parseServerEnv } from "./env";

describe("parseServerEnv", () => {
  it("parses a complete, valid environment", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:pw@localhost:5432/app",
      HAFSQL_HOST: "hafsql.example.org",
      HAFSQL_PORT: "6543",
      HAFSQL_DB: "haf_block_log",
      HAFSQL_USER: "reader",
      HAFSQL_PASSWORD: "reader-pw",
      HAFSQL_SSL: "false",
      HIVE_RPC_NODES: " https://rpc.one.example , https://rpc.two.example ",
    });

    expect(env).toEqual({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:pw@localhost:5432/app",
      HAFSQL_HOST: "hafsql.example.org",
      HAFSQL_PORT: 6543,
      HAFSQL_DB: "haf_block_log",
      HAFSQL_USER: "reader",
      HAFSQL_PASSWORD: "reader-pw",
      HAFSQL_SSL: false,
      HIVE_RPC_NODES: ["https://rpc.one.example", "https://rpc.two.example"],
      HAFSQL_FORCE_FALLBACK: false,
      HAFSQL_SIGNED_IN_ONLY: true,
      HAFSQL_MAX_QUERIES_PER_SECOND: 4,
      HIVE_RPC_MAX_CALLS_PER_SECOND: 32,
      HIVE_RPC_NODE_MAX_CALLS_PER_SECOND: 4,
      HIVE_RPC_NODE_MAX_CONCURRENT: 4,
      HIVE_RPC_ANONYMOUS_MAX_CALLS_PER_SECOND: 24,
      HIVE_RPC_ANONYMOUS_PAGE_MAX_CALLS_PER_SECOND: 16,
      RENDER_MAX_IN_FLIGHT: 16,
      RENDER_MAX_QUEUED: 32,
      INGEST_FORCE_FALLBACK: false,
      PERF_TRACE: false,
      SERVER_SIGNING_ENABLED: false,
      IMAGE_UPLOAD_ENABLED: false,
      ACCOUNT_CREATION_ENABLED: false,
      ACCOUNT_CREATION_QUEUE_LIMIT: 1,
      ACCOUNT_CREATION_TOKENS_PER_DAY: 1,
      IMAGE_HOSTER_URL: "https://images.hive.blog",
      SERVICE_WORKER_ENABLED: true,
      VIDEO_UPLOAD_ENABLED: false,
      SEARCH_INDEXING_ENABLED: false,
      BROWSER_CHAIN_READS: true,
      HIVE_RPC_CRAWLER_MAX_CALLS_PER_SECOND: 4,
      CSP_MODE: "report-only",
    });
  });

  it("applies defaults and leaves unused vars unset when they are missing", () => {
    expect(parseServerEnv({})).toEqual({
      NODE_ENV: "development",
      HAFSQL_PORT: 5432,
      HAFSQL_SSL: true,
      HIVE_RPC_NODES: DEFAULT_HIVE_RPC_NODES,
      HAFSQL_FORCE_FALLBACK: false,
      HAFSQL_SIGNED_IN_ONLY: true,
      HAFSQL_MAX_QUERIES_PER_SECOND: 4,
      HIVE_RPC_MAX_CALLS_PER_SECOND: 32,
      HIVE_RPC_NODE_MAX_CALLS_PER_SECOND: 4,
      HIVE_RPC_NODE_MAX_CONCURRENT: 4,
      HIVE_RPC_ANONYMOUS_MAX_CALLS_PER_SECOND: 24,
      HIVE_RPC_ANONYMOUS_PAGE_MAX_CALLS_PER_SECOND: 16,
      RENDER_MAX_IN_FLIGHT: 16,
      RENDER_MAX_QUEUED: 32,
      INGEST_FORCE_FALLBACK: false,
      PERF_TRACE: false,
      SERVER_SIGNING_ENABLED: false,
      IMAGE_UPLOAD_ENABLED: false,
      ACCOUNT_CREATION_ENABLED: false,
      ACCOUNT_CREATION_QUEUE_LIMIT: 1,
      ACCOUNT_CREATION_TOKENS_PER_DAY: 1,
      IMAGE_HOSTER_URL: "https://images.hive.blog",
      SERVICE_WORKER_ENABLED: true,
      VIDEO_UPLOAD_ENABLED: false,
      SEARCH_INDEXING_ENABLED: false,
      BROWSER_CHAIN_READS: true,
      HIVE_RPC_CRAWLER_MAX_CALLS_PER_SECOND: 4,
      CSP_MODE: "report-only",
    });
  });

  it("treats empty strings as unset", () => {
    const env = parseServerEnv({ DATABASE_URL: "", HAFSQL_PORT: "", HAFSQL_SSL: "" });

    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.HAFSQL_PORT).toBe(5432);
    expect(env.HAFSQL_SSL).toBe(true);
  });

  it.each([
    ["NODE_ENV", "staging"],
    ["DATABASE_URL", "not a url"],
    ["HAFSQL_PORT", "abc"],
    ["HAFSQL_PORT", "70000"],
    ["HAFSQL_SSL", "maybe"],
    ["HIVE_RPC_NODES", "not a url"],
    ["HIVE_RPC_NODES", "ftp://rpc.example"],
    ["HIVE_RPC_NODES", " , "],
  ])("rejects %s=%s and names the variable", (name, value) => {
    expect(() => parseServerEnv({ [name]: value })).toThrow(name);
  });

  it("keeps search indexing off unless its switch is set to true", () => {
    expect(parseServerEnv({}).SEARCH_INDEXING_ENABLED).toBe(false);
    expect(parseServerEnv({ SEARCH_INDEXING_ENABLED: "true" }).SEARCH_INDEXING_ENABLED).toBe(true);
  });

  it("keeps the service worker on unless its kill switch is set to false", () => {
    expect(parseServerEnv({}).SERVICE_WORKER_ENABLED).toBe(true);
    expect(parseServerEnv({ SERVICE_WORKER_ENABLED: "false" }).SERVICE_WORKER_ENABLED).toBe(false);
  });

  it("parses the Google client and the server-signing kill switch, which is off unless set", () => {
    expect(parseServerEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", SERVER_SIGNING_ENABLED: "true" })).toMatchObject({
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret",
      SERVER_SIGNING_ENABLED: true,
    });
    expect(parseServerEnv({ SERVER_SIGNING_ENABLED: "" }).SERVER_SIGNING_ENABLED).toBe(false);
    expect(() => parseServerEnv({ SERVER_SIGNING_ENABLED: "maybe" })).toThrow("SERVER_SIGNING_ENABLED");
    // Image uploads have their own switch, also off unless set.
    expect(parseServerEnv({ IMAGE_UPLOAD_ENABLED: "true" }).IMAGE_UPLOAD_ENABLED).toBe(true);
    expect(parseServerEnv({}).IMAGE_UPLOAD_ENABLED).toBe(false);
  });

  it("never carries the app account's posting key", () => {
    expect(parseServerEnv({ HIVEBRAPP_POSTING_KEY: "5K-not-a-real-key" })).not.toHaveProperty("HIVEBRAPP_POSTING_KEY");
  });

  it("reports every bad variable at once", () => {
    expect(() => parseServerEnv({ NODE_ENV: "staging", HAFSQL_PORT: "abc" })).toThrow(
      /NODE_ENV[\s\S]*HAFSQL_PORT|HAFSQL_PORT[\s\S]*NODE_ENV/,
    );
  });

  it("never echoes a value in the error message", () => {
    const secret = "s3cret-not-a-url";

    expect(() => parseServerEnv({ DATABASE_URL: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(secret) }),
    );
  });
});
