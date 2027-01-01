import { describe, expect, it, vi } from "vitest";

import { HafsqlBusyError, HafsqlReservedError, HafsqlUnavailableError } from "./hafsql/errors";
import { HiveRpcError } from "./hive-rpc/client";
import { createRefusalLog, expectedRefusal, logUnlessRefused, ReadRefusedError } from "./refusal";

describe("expectedRefusal", () => {
  it("names the gateways' on-purpose refusals", () => {
    expect(expectedRefusal(new HafsqlReservedError())).toBe("reserved");
    expect(expectedRefusal(new HafsqlBusyError("rate"))).toBe("busy");
    expect(expectedRefusal(new HiveRpcError("busy", "condenser_api.get_accounts", "not tried (anonymous-pages)"))).toBe("busy");
    expect(expectedRefusal(new ReadRefusedError("wallet.chain", "reserved"))).toBe("reserved");
  });

  it("is null for failures, which must surface", () => {
    expect(expectedRefusal(new HiveRpcError("unavailable", "condenser_api.get_accounts", "no node answered"))).toBeNull();
    expect(expectedRefusal(new HiveRpcError("rpc", "bridge.get_post", "assert"))).toBeNull();
    expect(expectedRefusal(new HafsqlUnavailableError())).toBeNull();
    expect(expectedRefusal(new TypeError("bug"))).toBeNull();
  });
});

describe("the refusal log", () => {
  it("counts every refusal and writes one line per read and reason per minute", () => {
    const info = vi.fn();
    let now = 0;
    const log = createRefusalLog({ log: { info, error: vi.fn() }, now: () => now });
    for (let i = 0; i < 500; i += 1) log.record("wallet.account", "busy");
    log.record("user.list", "reserved");
    expect(info).toHaveBeenCalledTimes(2);
    now = 61_000;
    log.record("wallet.account", "busy");
    expect(info).toHaveBeenCalledTimes(3);
    expect(info.mock.calls[2][0]).toContain("499 more");
    expect(log.stats()).toEqual({ total: 502, reads: { "wallet.account": { busy: 501 }, "user.list": { reserved: 1 } } });
  });

  it("logUnlessRefused writes failures only", () => {
    const error = vi.fn();
    logUnlessRefused({ error }, "loadVoters", new HafsqlReservedError());
    expect(error).not.toHaveBeenCalled();
    logUnlessRefused({ error }, "loadVoters", new TypeError("bug"));
    expect(error).toHaveBeenCalledWith("loadVoters failed: TypeError");
  });
});
