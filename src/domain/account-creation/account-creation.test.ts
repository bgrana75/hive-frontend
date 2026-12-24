import { describe, expect, it } from "vitest";

import { creationEmailKey, creationRefusal, expectedWait, isGmailAddress, type EligibilityFacts } from "./account-creation";

describe("Gmail only, aliases folded", () => {
  it("accepts gmail.com and googlemail.com only", () => {
    expect(isGmailAddress("Name@Gmail.com")).toBe(true);
    expect(isGmailAddress("name@googlemail.com")).toBe(true);
    for (const email of ["name@outlook.com", "name@gmail.com.br", "name@mail.gmail.com", "gmail.com", "name@gmai1.com"]) expect(isGmailAddress(email), email).toBe(false);
  });

  it("gives one key per mailbox: dots, +tags, case and googlemail do not make a second account", () => {
    const key = creationEmailKey("joao.silva@gmail.com");
    expect(key).toBe("joaosilva@gmail.com");
    for (const alias of ["JoaoSilva@gmail.com", "j.o.a.o.silva@gmail.com", "joaosilva+hive@gmail.com", "joao.silva+1@googlemail.com", "JOAO.SILVA@GOOGLEMAIL.COM"]) {
      expect(creationEmailKey(alias), alias).toBe(key);
    }
    expect(creationEmailKey("joao@outlook.com")).toBeNull();
  });
});

describe("creationRefusal", () => {
  const base: EligibilityFacts = { offered: true, email: "a.b@gmail.com", linkedAccount: null, subHasRequest: false, mailboxHasRequest: false };

  it("is eligible for a Gmail user with no link and no earlier creation", () => {
    expect(creationRefusal(base)).toBeNull();
  });

  it("refuses in order: off, already created (by this Google account or an alias), linked, not Gmail", () => {
    expect(creationRefusal({ ...base, offered: false })).toBe("switched-off");
    expect(creationRefusal({ ...base, subHasRequest: true })).toBe("already-created");
    expect(creationRefusal({ ...base, mailboxHasRequest: true })).toBe("already-created");
    expect(creationRefusal({ ...base, linkedAccount: "alice" })).toBe("already-linked");
    expect(creationRefusal({ ...base, email: "a@outlook.com" })).toBe("not-gmail");
  });
});

describe("expectedWait", () => {
  it("is soon while tokens on hand cover the position, then whole days at the claim rate", () => {
    expect(expectedWait(1, 1, 1)).toEqual({ kind: "soon" });
    expect(expectedWait(2, 2, 1)).toEqual({ kind: "soon" });
    expect(expectedWait(1, 0, 1)).toEqual({ kind: "days", days: 1 });
    expect(expectedWait(5, 1, 1)).toEqual({ kind: "days", days: 4 });
    expect(expectedWait(5, 0, 2)).toEqual({ kind: "days", days: 3 });
    expect(expectedWait(3, null, 1)).toEqual({ kind: "days", days: 3 });
  });
});
