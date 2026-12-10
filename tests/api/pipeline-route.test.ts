import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/pipeline/run", () => ({
  runPipeline: vi.fn(),
}));

import { POST } from "@/app/api/pipeline/route";
import { runPipeline } from "@/lib/pipeline/run";

const mockRun = vi.mocked(runPipeline);
type PipelineResultValue = Awaited<ReturnType<typeof runPipeline>>;

function makeRequest(body: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/pipeline", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
}

function sseEvents(text: string): string[] {
  return text
    .split("\n\n")
    .filter((chunk) => chunk.trim().length > 0)
    .map((chunk) => /event: (\w+)/.exec(chunk)?.[1] ?? "");
}

const VALID_BODY = JSON.stringify({ sql: "CREATE TABLE t (id INT);", records: 2 });

afterEach(() => {
  mockRun.mockReset();
});

describe("POST /api/pipeline validation", () => {
  it("rejects a null body with 400 instead of crashing", async () => {
    const res = await POST(makeRequest("null"));
    expect(res.status).toBe(400);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects non-object bodies with 400", async () => {
    const res = await POST(makeRequest("42"));
    expect(res.status).toBe(400);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects a non-string sql field with 400", async () => {
    const res = await POST(makeRequest(JSON.stringify({ sql: 42, records: 1 })));
    expect(res.status).toBe(400);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects blank sql and non-integer records with 400", async () => {
    const blank = await POST(makeRequest(JSON.stringify({ sql: "   ", records: 1 })));
    expect(blank.status).toBe(400);
    const stringRecords = await POST(makeRequest(JSON.stringify({ sql: "SELECT 1;", records: "1" })));
    expect(stringRecords.status).toBe(400);
    const floatRecords = await POST(makeRequest(JSON.stringify({ sql: "SELECT 1;", records: 1.5 })));
    expect(floatRecords.status).toBe(400);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects non-JSON content types with 415", async () => {
    const res = await POST(makeRequest(VALID_BODY, { "Content-Type": "text/plain" }));
    expect(res.status).toBe(415);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests with 403", async () => {
    const res = await POST(makeRequest(VALID_BODY, { Origin: "http://evil.example" }));
    expect(res.status).toBe(403);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("rejects a second concurrent run with 409", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockRun.mockImplementation(async () => {
      await gate;
      return {} as unknown as PipelineResultValue;
    });

    const first = await POST(makeRequest(VALID_BODY));
    const second = await POST(makeRequest(VALID_BODY));
    expect(second.status).toBe(409);
    expect(mockRun).toHaveBeenCalledTimes(1);

    release();
    await first.text();
  });
});

describe("POST /api/pipeline streaming", () => {
  it("streams log, paso and resultado events in order", async () => {
    mockRun.mockImplementation(async (_sql, _records, log, onStep) => {
      log("[Fase 1] ok");
      onStep?.(0, { headline: "Dialecto: MySQL", items: [] });
      return {} as unknown as PipelineResultValue;
    });

    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const text = await res.text();
    expect(sseEvents(text)).toEqual(["log", "paso", "resultado"]);
    expect(text).toContain("[Fase 1] ok");
  });

  it("emits a fatal event and no resultado when the pipeline fails", async () => {
    mockRun.mockRejectedValue(new Error("boom: cannot reach MySQL"));

    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(sseEvents(text)).toEqual(["fatal"]);
    expect(text).toContain("boom: cannot reach MySQL");
  });
});
