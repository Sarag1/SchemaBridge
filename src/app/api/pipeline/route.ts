import { NextRequest } from "next/server";
import { runPipeline } from "@/lib/pipeline/run";

export const maxDuration = 300;

interface PipelineRequest {
  sql: string;
  records: number;
}

export async function POST(request: NextRequest) {
  let body: PipelineRequest;
  try {
    body = (await request.json()) as PipelineRequest;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.sql || !body.sql.trim()) {
    return Response.json({ error: "The SQL script is empty." }, { status: 400 });
  }
  if (!Number.isInteger(body.records) || body.records < 1 || body.records > 50) {
    return Response.json({ error: "Records per table must be an integer between 1 and 50." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, payload: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        const result = await runPipeline(
          body.sql,
          body.records,
          (msg) => send("log", { msg }),
          (step, summary) => send("paso", { step, summary }),
        );
        send("resultado", result);
      } catch (err) {
        send("fatal", { error: (err as Error).message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
