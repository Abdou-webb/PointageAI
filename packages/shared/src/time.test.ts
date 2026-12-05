import { describe, expect, it } from "vitest";
import { formatTime, parseDuration, parseTime } from "./time";

describe("parseTime", () => {
  it.each([
    ["8h30", 510],
    ["08H30", 510],
    ["8 h 30", 510],
    ["8h30min", 510],
    ["8:30", 510],
    ["8.30", 510],
    ["830", 510],
    ["0830", 510],
    ["8h", 480],
    ["8", 480],
    ["8h5", 485],
    ["8,5", 510],
    ["17:45", 1065],
    ["24:00", 0],
  ])("%s -> %i", (input, expected) => {
    expect(parseTime(input)).toBe(expected);
  });

  it("corrige les confusions OCR courantes", () => {
    expect(parseTime("O8:3O")).toBe(510);
    expect(parseTime("l7h45")).toBe(1065);
    expect(parseTime("S:15")).toBe(315);
  });

  it("valeurs Excel numériques", () => {
    expect(parseTime(0.354166667)).toBe(510);
    expect(parseTime(8.5)).toBe(510);
    expect(parseTime(1745)).toBe(1065);
  });

  it.each(["", "abc", "25:00", "8:75", "12345", null, -1])("rejette %s", (input) => {
    expect(parseTime(input)).toBeNull();
  });
});

describe("formatTime / parseDuration", () => {
  it("formate en HH:mm", () => {
    expect(formatTime(510)).toBe("08:30");
    expect(formatTime(1500)).toBe("01:00");
    expect(formatTime(null)).toBe("");
  });

  it("lit les durées", () => {
    expect(parseDuration(8.5)).toBe(510);
    expect(parseDuration("8,5")).toBe(510);
    expect(parseDuration("2h15")).toBe(135);
    expect(parseDuration("x")).toBeNull();
  });
});
