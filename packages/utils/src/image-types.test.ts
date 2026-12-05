import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { imageExtensionFor, imageMimeType } from "./image-types";

describe("imageMimeType", () => {
  it("reads an extension with or without its dot", () => {
    expect(imageMimeType("png")).toEqual(Option.some("image/png"));
    expect(imageMimeType(".JPEG")).toEqual(Option.some("image/jpeg"));
  });

  it("returns nothing for another file", () => {
    expect(imageMimeType(".txt")).toEqual(Option.none());
    expect(imageMimeType("")).toEqual(Option.none());
  });
});

describe("imageExtensionFor", () => {
  it("picks one extension for a type two of them share", () => {
    expect(imageExtensionFor("image/jpeg")).toEqual(Option.some(".jpg"));
    expect(imageExtensionFor("image/png; charset=binary")).toEqual(Option.some(".png"));
  });

  it("returns nothing for another type", () => {
    expect(imageExtensionFor("text/plain")).toEqual(Option.none());
  });
});
