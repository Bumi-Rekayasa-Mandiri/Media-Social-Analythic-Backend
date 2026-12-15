import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { MongoClient, Db } from "mongodb";

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private client: MongoClient | null = null;
  private clientPromise: Promise<MongoClient | null> | null = null;
  private lastFailedAt = 0;
  private missingEnvWarned = false;
  private readonly retryIntervalMs = 15 * 1000;

  async getDb(): Promise<Db | null> {
    const uri = process.env.MONGODB_URI;
    const dbName = process.env.MONGODB_DB_NAME;
    if (!uri || !dbName) {
      if (!this.missingEnvWarned) {
        this.missingEnvWarned = true;
        console.warn(
          `[MongoDB] Konfigurasi belum lengkap: MONGODB_URI=${uri ? "set" : "MISSING"}, MONGODB_DB_NAME=${dbName ? "set" : "MISSING"}`
        );
      }
      return null;
    }
    this.missingEnvWarned = false;

    if (this.client) {
      try {
        return this.client.db(dbName);
      } catch {
        this.client = null;
      }
    }

    if (Date.now() - this.lastFailedAt < this.retryIntervalMs) {
      return null;
    }

    if (!this.clientPromise) {
      this.clientPromise = (async () => {
        let c: MongoClient | null = null;
        try {
          c = new MongoClient(uri, {
            serverSelectionTimeoutMS: 5000,
            connectTimeoutMS: 5000,
          });
          c.on("error", (err) => {
            console.warn("[MongoDB] Client error:", err instanceof Error ? err.message : String(err));
            this.client = null;
            this.clientPromise = null;
          });
          c.on("close", () => {
            this.client = null;
            this.clientPromise = null;
          });
          await c.connect();
          this.client = c;
          return c;
        } catch (err: unknown) {
          if (c) {
            await c.close().catch(() => {});
          }
          this.client = null;
          this.clientPromise = null;
          this.lastFailedAt = Date.now();
          const msg = err instanceof Error ? err.message : String(err);
          console.warn("[MongoDB] Connection not reachable:", msg);
          return null;
        }
      })();
    }

    const resolved = await this.clientPromise;
    if (!resolved) return null;
    return resolved.db(dbName);
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.close().catch(() => {});
      this.client = null;
    }
  }
}
