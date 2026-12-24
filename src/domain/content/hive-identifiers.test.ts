import { describe, expect, it } from "vitest";

import { isAccountName } from "./hive-identifiers";

/** hived's `detail::check_account_name` (libraries/protocol/authority.cpp), case by case. */
describe("isAccountName", () => {
  it("accepts names the chain accepts", () => {
    for (const name of ["abc", "a12", "alice", "a-b", "a--b", "abc.def", "abc.d-f.g12", "a".repeat(16)]) expect(isAccountName(name), name).toBe(true);
  });

  it("refuses names the chain refuses", () => {
    for (const name of ["ab", "a".repeat(17), "1abc", "-abc", "abc-", "Abc", "ab_c", "abc.de", "abc..def", ".abc", "abc.", "abc def", "ábc", "abc.1de"]) {
      expect(isAccountName(name), name).toBe(false);
    }
  });
});
