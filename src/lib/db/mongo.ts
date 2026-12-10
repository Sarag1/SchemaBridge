import { MongoClient } from "mongodb";
import { MONGO_DB, MONGO_URI } from "@/lib/detection/patterns";

export async function withMongo<T>(fn: (db: ReturnType<MongoClient["db"]>) => Promise<T>): Promise<T> {
  const client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
    connectTimeoutMS: 5_000,
  });
  try {
    await client.connect();
    return await fn(client.db(MONGO_DB));
  } finally {
    await client.close();
  }
}
