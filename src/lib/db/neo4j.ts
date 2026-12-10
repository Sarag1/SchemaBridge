import neo4j, { type Driver } from "neo4j-driver";
import { NEO4J_PASSWORD, NEO4J_URI, NEO4J_USER } from "@/lib/detection/patterns";

export async function withNeo4j<T>(fn: (driver: Driver) => Promise<T>): Promise<T> {
  // disableLosslessIntegers returns plain JS numbers so JSON.stringify renders
  // 3 instead of {"low":3,"high":0} in results and Gemini prompts.
  const driver = neo4j.driver(NEO4J_URI, neo4j.auth.basic(NEO4J_USER, NEO4J_PASSWORD), {
    disableLosslessIntegers: true,
  });
  try {
    await driver.verifyConnectivity();
    return await fn(driver);
  } finally {
    await driver.close();
  }
}
