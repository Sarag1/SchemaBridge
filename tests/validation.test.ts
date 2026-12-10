import { describe, expect, it } from "vitest";
import { validateRecordCount } from "@/lib/validation/records";

describe("validateRecordCount", () => {
  it("accepts the inclusive range 1..50", () => {
    expect(validateRecordCount(1)).toBeNull();
    expect(validateRecordCount(5)).toBeNull();
    expect(validateRecordCount(50)).toBeNull();
  });

  it("rejects out-of-range and non-integer values", () => {
    expect(validateRecordCount(0)).toMatch(/between 1 and 50/);
    expect(validateRecordCount(51)).toMatch(/between 1 and 50/);
    expect(validateRecordCount(-3)).toMatch(/between 1 and 50/);
    expect(validateRecordCount(Number.NaN)).toMatch(/integer/);
    expect(validateRecordCount(3.5)).toMatch(/integer/);
  });
});
