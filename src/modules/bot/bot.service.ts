import { Injectable } from "@nestjs/common";
import { DatabaseService } from "../../database/database.service";

export interface BotAuditLog {
  id: string;
  sender: string;
  query: string;
  toolCalled: string;
  responseSummary: string;
  timestamp: string;
  status: "Sukses" | "Gagal";
}

@Injectable()
export class BotService {
  private cachedLogs: BotAuditLog[] = [];
  private lastFetchTime = 0;
  private readonly ttlMs = 20 * 1000;

  constructor(private readonly dbService: DatabaseService) {}

  async getLogs(): Promise<{ success: boolean; source: string; data: BotAuditLog[] }> {
    const now = Date.now();
    if (this.cachedLogs.length > 0 && now - this.lastFetchTime < this.ttlMs) {
      return {
        success: true,
        source: "memory_cache",
        data: this.cachedLogs,
      };
    }

    const db = await this.dbService.getDb();
    if (db) {
      const docs = await db
        .collection("whatsapp")
        .find({ sender_name: "Bot BRM" })
        .sort({ timestamp: -1 })
        .limit(30)
        .toArray();

      if (docs && docs.length > 0) {
        const mapped: BotAuditLog[] = docs.map((d) => ({
          id: d._id?.toString() || d.message_id || `log-${Date.now()}`,
          sender: d.quoted_sender || d.chat_id || "Pengguna WhatsApp",
          query: d.quoted_text || "(Pesan masuk)",
          toolCalled: d.tool_called || "LangChain Conversational Agent",
          responseSummary: d.raw_text || "Telah diproses oleh asisten AI.",
          timestamp: d.timestamp || new Date().toISOString(),
          status: d.status === "Gagal" ? "Gagal" : "Sukses",
        }));
        this.cachedLogs = mapped;
        this.lastFetchTime = now;
        return {
          success: true,
          source: "mongodb",
          data: mapped,
        };
      }
    }

    return {
      success: true,
      source: "empty",
      data: [],
    };
  }
}
