import { spawn } from "node:child_process";
import { CASSANDRA_CONTAINER } from "@/lib/detection/patterns";

/** Runs a CQL script inside the Cassandra container via cqlsh (no driver needed). */
export function runCqlsh(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", CASSANDRA_CONTAINER, "cqlsh"]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (err) => reject(new Error(`docker exec failed: ${err.message}`)));
    child.on("close", (code) => {
      const failed =
        code !== null && code !== 0 ||
        /Exception|Syntax error|InvalidRequest/i.test(stderr) ||
        /Exception|Syntax error|InvalidRequest/i.test(stdout);
      if (failed) {
        reject(new Error(stderr.trim() || stdout.trim() || `cqlsh exited with code ${code}`));
      } else {
        resolve(stdout.trim());
      }
    });
    child.stdin.write(script);
    child.stdin.end();
  });
}
