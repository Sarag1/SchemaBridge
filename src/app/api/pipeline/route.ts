import { NextRequest } from "next/server";
import { runPipeline } from "@/lib/pipeline/run";

export const maxDuration = 300;

interface PipelineRequest {
  sql: string;
  records: number;
}

/** One pipeline at a time: concurrent runs would reset each other's sandboxes. */
let pipelineBusy = false;

export async function POST(request: NextRequest) {
  if (pipelineBusy) {
    return Response.json(
      { error: "There is already a pipeline run in progress; wait for it to finish." },
      { status: 409 },
    );
  }

  const contentType = request.headers.get("content-type");
  if (contentType && !/json/i.test(contentType)) {
    return Response.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }

  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("host");
    try {
      if (new URL(origin).host !== host) {
        return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
      }
    } catch {
      return Response.json({ error: "Invalid Origin header." }, { status: 403 });
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "The request body must be a JSON object." }, { status: 400 });
  }
  const { sql, records } = body as Partial<PipelineRequest>;

  if (typeof sql !== "string" || !sql.trim()) {
    return Response.json({ error: "The SQL script is empty." }, { status: 400 });
  }
  if (typeof records !== "number" || !Number.isInteger(records) || records < 1 || records > 50) {
    return Response.json({ error: "Records per table must be an integer between 1 and 50." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      pipelineBusy = true;
      let clientGone = false;
      const send = (event: string, payload: unknown) => {
        if (clientGone) throw new Error("client disconnected");
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          clientGone = true;
          throw new Error("client disconnected");
        }
      };

      try {
        const result = await runPipeline(
          sql,
          records,
          (msg) => send("log", { msg }),
          (step, summary) => send("paso", { step, summary }),
        );
        send("resultado", result);
      } catch (err) {
        if (!clientGone) {
          try {
            send("fatal", { error: (err as Error).message });
          } catch {
            // the client is gone: nothing left to report
          }
        }
      } finally {
        pipelineBusy = false;
        try {
          controller.close();
        } catch {
          // stream already cancelled by the client
        }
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
