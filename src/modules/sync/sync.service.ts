import { Injectable } from "@nestjs/common";

@Injectable()
export class SyncService {
  async triggerScrape() {
    const webhookUrl = process.env.N8N_WEBHOOK_URL;
    const webhookSecret = process.env.N8N_WEBHOOK_SECRET;
    if (!webhookUrl || !webhookSecret) {
      throw new Error("N8N_WEBHOOK_URL dan N8N_WEBHOOK_SECRET wajib diisi di file .env");
    }

    let isConnected = false;

    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-BRM-Webhook-Secret": webhookSecret,
        },
        body: JSON.stringify({
          triggerSource: "web-dashboard",
          broadcast: false,
          timestamp: new Date().toISOString(),
        }),
      }).catch(() => null);

      isConnected = !!(res && res.ok);
    } catch {
      isConnected = false;
    }

    return {
      success: isConnected,
      n8nTriggered: isConnected,
      message: isConnected
        ? "Pipeline sinkronisasi n8n berhasil dipicu."
        : "Webhook n8n tidak dapat dijangkau.",
      syncedAt: new Date().toISOString(),
    };
  }
}
