import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { pinKeyOf } from "./pins";

describe("pin keys", () => {
  it("writes a path with forward slashes and no edge slash", () => {
    expect(pinKeyOf("docs\\guide.md")).toEqual(Option.some("docs/guide.md"));
    expect(pinKeyOf("/docs/guide.md/")).toEqual(Option.some("docs/guide.md"));
  });

  it("leaves out paths that name nothing or leave the folder", () => {
    expect(pinKeyOf("")).toEqual(Option.none());
    expect(pinKeyOf("/")).toEqual(Option.none());
    expect(pinKeyOf("../outside.md")).toEqual(Option.none());
    expect(pinKeyOf("docs//guide.md")).toEqual(Option.none());
    expect(pinKeyOf("./guide.md")).toEqual(Option.none());
  });
});
