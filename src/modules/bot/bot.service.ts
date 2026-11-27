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

    const liveLogs = await this.fetchLiveLogsFromN8N();
    if (liveLogs.length > 0) {
      this.cachedLogs = liveLogs;
      this.lastFetchTime = now;
      return {
        success: true,
        source: "n8n_live_executions",
        data: liveLogs,
      };
    }

    const db = await this.dbService.getDb();
    if (db) {
      const docs = await db.collection("whatsapp").find({}).sort({ timestamp: -1 }).limit(20).toArray();
      if (docs && docs.length > 0) {
        const mapped = docs.map((d) => ({
          id: d._id?.toString() || d.message_id || `log-${Date.now()}`,
          sender: d.sender_name || d.chat_id || "Pengguna WhatsApp",
          query: d.raw_text || d.prompt || "(Pesan masuk)",
          toolCalled: "LangChain WhatsApp Assistant",
          responseSummary: d.quoted_text || "Telah diproses oleh asisten AI.",
          timestamp: d.timestamp || new Date().toISOString(),
          status: "Sukses" as const,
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

  private async fetchLiveLogsFromN8N(): Promise<BotAuditLog[]> {
    const n8nUrl = process.env.N8N_API_URL;
    const apiKey = process.env.N8N_API_KEY;
    const workflowId = process.env.N8N_BOT_WORKFLOW_ID;
    if (!n8nUrl || !apiKey || !workflowId) {
      return [];
    }

    try {
      const res = await fetch(
        `${n8nUrl}/api/v1/executions?workflowId=${workflowId}&limit=30&includeData=true`,
        {
          headers: {
            "X-N8N-API-KEY": apiKey,
          },
          signal: AbortSignal.timeout(8000),
        }
      );

      if (!res.ok) return [];
      const json = await res.json();
      const executions = json.data || [];

      const logs: BotAuditLog[] = [];

      for (const exec of executions) {
        const runData = exec.data?.resultData?.runData;
        if (!runData) continue;

        const parseNode = runData["Parse & Detect Message"];
        const parseItem = parseNode?.[0]?.data?.main?.[0]?.[0]?.json;

        const rawText = parseItem?.raw_text || parseItem?.prompt;
        if (!rawText || rawText.trim() === "" || rawText.includes("message.ack")) {
          continue;
        }

        const toolNames: string[] = [];
        for (const nodeName of Object.keys(runData)) {
          if (
            nodeName.startsWith("Tool") ||
            nodeName.includes("Analytics") ||
            nodeName.includes("Search") ||
            nodeName.includes("Fetch")
          ) {
            toolNames.push(nodeName);
          }
        }
        const toolCalled =
          toolNames.length > 0 ? toolNames.join(", ") : "LangChain Conversational Agent";

        const botReplyNode = runData["Prepare Bot Message Log"];
        const botReplyItem = botReplyNode?.[0]?.data?.main?.[0]?.[0]?.json;
        const responseSummary =
          botReplyItem?.raw_text ||
          (exec.status === "success"
            ? "Pesan berhasil dijawab oleh asisten AI."
            : "Terjadi gangguan saat memproses balasan.");

        const sender = parseItem?.sender_name || parseItem?.sender || "Pengguna WhatsApp";

        logs.push({
          id: String(exec.id),
          sender,
          query: rawText,
          toolCalled,
          responseSummary,
          timestamp: exec.startedAt || new Date().toISOString(),
          status: exec.status === "success" ? "Sukses" : "Gagal",
        });
      }

      return logs;
    } catch {
      return [];
    }
  }
}
