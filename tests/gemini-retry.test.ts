import { describe, expect, it } from "vitest";
import { isTransientGeminiError } from "@/lib/gemini/client";

describe("isTransientGeminiError", () => {
  it("treats service saturation and rate limits as retryable", () => {
    expect(
      isTransientGeminiError('{"error":{"code":503,"message":"This model is currently experiencing high demand","status":"UNAVAILABLE"}}'),
    ).toBe(true);
    expect(isTransientGeminiError('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')).toBe(true);
    expect(isTransientGeminiError("fetch failed: network error")).toBe(true);
    expect(isTransientGeminiError("socket hang up ECONNRESET")).toBe(true);
  });

  it("does not retry permanent errors", () => {
    expect(isTransientGeminiError('{"error":{"code":404,"message":"model not found","status":"NOT_FOUND"}}')).toBe(false);
    expect(isTransientGeminiError("API key not valid. Please pass a valid API key.")).toBe(false);
  });
});
