import { describe, expect, it } from "vitest";

import { normaliseEmail } from "./email";

describe("normaliseEmail", () => {
  it.each([
    ["alice@example.com", "alice@example.com"],
    ["  Alice@Example.COM ", "alice@example.com"],
    ["alice+news@example.com", "alice@example.com"],
    ["alice+a+b@example.com", "alice@example.com"],
    ["a.l.i.c.e@example.com", "a.l.i.c.e@example.com"],
    ["a.l.i.c.e@gmail.com", "alice@gmail.com"],
    ["A.Lice+hive@GMail.com", "alice@gmail.com"],
    ["alice@googlemail.com", "alice@gmail.com"],
    ["a.lice+x@googlemail.com", "alice@gmail.com"],
    ["alice@gmail.com.", "alice@gmail.com"],
    ["alice@mail.gmail.com", "alice@mail.gmail.com"],
    ["first.last@company.co.uk", "first.last@company.co.uk"],
    ["ＡＬＩＣＥ@gmail.com", "alice@gmail.com"],
    ["alice@ｇｍａｉｌ.com", "alice@gmail.com"],
    ["jürgen@Bücher.de", "jürgen@xn--bcher-kva.de"],
    ["jürgen@xn--bcher-kva.de", "jürgen@xn--bcher-kva.de"],
    ["ÉLODIE@example.fr", "élodie@example.fr"],
    ["élodie@example.fr", "élodie@example.fr"],
  ])("%s → %s", (input, expected) => {
    expect(normaliseEmail(input)).toBe(expected);
  });

  it("gives every alias of one Gmail mailbox the same form", () => {
    const forms = ["johndoe@gmail.com", "John.Doe@gmail.com", "j.o.h.n.d.o.e+x@googlemail.com", "JOHNDOE+hive@GMAIL.COM"].map(
      normaliseEmail,
    );
    expect(new Set(forms)).toEqual(new Set(["johndoe@gmail.com"]));
  });

  it("keeps different mailboxes apart", () => {
    expect(normaliseEmail("alice@example.com")).not.toBe(normaliseEmail("alice@example.org"));
    expect(normaliseEmail("alice1@gmail.com")).not.toBe(normaliseEmail("alice@gmail.com"));
  });

  it.each([
    "",
    "   ",
    "alice",
    "@example.com",
    "alice@",
    "+tag@example.com",
    "+@gmail.com",
    "...@gmail.com",
    "al ice@example.com",
    "alice@exa mple.com",
    "alice@@example.com",
    "alice@example.com/path",
    "alice@[127.0.0.1]",
    "alice@exa:mple.com",
    "alice@.",
  ])("refuses %j", (input) => {
    expect(normaliseEmail(input)).toBeNull();
  });
});
