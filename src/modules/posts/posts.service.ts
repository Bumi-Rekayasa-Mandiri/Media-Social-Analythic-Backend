import { Injectable } from "@nestjs/common";
import * as ExcelJS from "exceljs";
import { DatabaseService } from "../../database/database.service";
import { InstagramPost, PostInsight } from "../../common/types/analytics.types";

@Injectable()
export class PostsService {
  private cachedPosts: InstagramPost[] = [];
  private lastFetchTime = 0;
  private readonly ttlMs = 10 * 60 * 1000;
  private postInsightsMap: Map<string, PostInsight> = new Map();

  constructor(private readonly dbService: DatabaseService) {}

  async findAll(): Promise<{ success: boolean; source: string; data: InstagramPost[]; total: number }> {
    const now = Date.now();
    if (this.cachedPosts.length > 0 && now - this.lastFetchTime < this.ttlMs) {
      return {
        success: true,
        source: "memory_cache",
        data: this.cachedPosts.map((p) => this.attachInsight(p)),
        total: this.cachedPosts.length,
      };
    }

    const livePosts = await this.fetchLiveFromMeta();
    if (livePosts.length > 0) {
      this.cachedPosts = livePosts;
      this.lastFetchTime = now;
      await this.saveToDatabase(livePosts);
      return {
        success: true,
        source: "meta_graph_api",
        data: livePosts.map((p) => this.attachInsight(p)),
        total: livePosts.length,
      };
    }

    const db = await this.dbService.getDb();
    if (db) {
      const docs = await db.collection("instagram_posts").find({}).sort({ timestamp: -1 }).toArray();
      if (docs && docs.length > 0) {
        const mapped = docs.map((d: any) => this.mapDocToPost(d));
        this.cachedPosts = mapped;
        this.lastFetchTime = now;
        return {
          success: true,
          source: "mongodb",
          data: mapped.map((p) => this.attachInsight(p)),
          total: mapped.length,
        };
      }
    }

    return {
      success: true,
      source: "empty",
      data: [],
      total: 0,
    };
  }

  async findOne(id: string): Promise<InstagramPost | null> {
    const { data } = await this.findAll();
    return data.find((p) => p.id === id || p.shortcode === id) || null;
  }

  setPostInsight(postId: string, insight: PostInsight) {
    this.postInsightsMap.set(postId, insight);
  }

  getPostInsight(postId: string): PostInsight | null {
    return this.postInsightsMap.get(postId) || null;
  }

  getAllInsights(): Record<string, PostInsight> {
    const result: Record<string, PostInsight> = {};
    for (const [k, v] of this.postInsightsMap.entries()) {
      result[k] = v;
    }
    return result;
  }

  private attachInsight(post: InstagramPost): InstagramPost {
    const insight = this.postInsightsMap.get(post.id) || this.postInsightsMap.get(post.shortcode);
    if (insight) {
      return { ...post, aiInsight: insight };
    }
    return post;
  }

  private async fetchLiveFromMeta(): Promise<InstagramPost[]> {
    const token = process.env.META_ACCESS_TOKEN;
    const accountId = process.env.INSTAGRAM_ACCOUNT_ID;
    const graphVersion = process.env.META_GRAPH_API_VERSION;
    if (!token || !accountId || !graphVersion) return [];

    try {
      const fields = "id,caption,media_type,timestamp,permalink,like_count,comments_count,media_url,thumbnail_url,insights.metric(views,reach,saved,shares,total_interactions)";
      let nextUrl: string | null = `https://graph.facebook.com/${graphVersion}/${accountId}/media?fields=${encodeURIComponent(fields)}&limit=50&access_token=${token}`;
      const rawPosts: any[] = [];

      while (nextUrl) {
        const res: Response = await fetch(nextUrl, { headers: { Accept: "application/json" } });
        if (!res.ok) {
          const errText = await res.text();
          console.warn("[Meta API] Non-OK status:", res.status, errText);
          break;
        }

        const json: any = await res.json();
        if (Array.isArray(json.data)) {
          rawPosts.push(...json.data);
        }

        nextUrl = json.paging?.next || null;
      }

      console.log(`[Meta API] Berhasil menarik ${rawPosts.length} postingan live dari Meta`);

      return rawPosts.map((p: any) => {
        const metrics: Record<string, number> = { views: 0, reach: 0, saved: 0, shares: 0, total_interactions: 0 };
        if (p.insights?.data) {
          p.insights.data.forEach((item: any) => {
            metrics[item.name] = item.values?.[0]?.value || 0;
          });
        }

        const permalink = p.permalink || "";
        const match = permalink.match(/\/(p|reel)\/([a-zA-Z0-9_-]+)/);
        const shortcode = match ? match[2] : p.id;
        const typeStr = p.media_type === "VIDEO" ? "Reel/Video" : p.media_type === "CAROUSEL_ALBUM" ? "Post/Carousel" : "Post/Image";
        const tags = (p.caption || "").match(/#[a-zA-Z0-9_]+/g)?.map((t: string) => t.replace("#", "")) || [];

        return {
          id: p.id,
          shortcode,
          type: typeStr,
          caption: p.caption || "",
          postUrl: permalink,
          imageUrl: p.media_type === "VIDEO" ? (p.thumbnail_url || p.media_url || "") : (p.media_url || ""),
          likes: p.like_count || 0,
          comments: p.comments_count || 0,
          views: metrics.views || 0,
          reach: metrics.reach || 0,
          saved: metrics.saved || 0,
          shares: metrics.shares || 0,
          interactions: metrics.total_interactions ?? ((p.like_count || 0) + (p.comments_count || 0) + (metrics.saved || 0) + (metrics.shares || 0)),
          publishedAt: p.timestamp || new Date().toISOString(),
          tags,
        };
      });
    } catch (err: unknown) {
      console.error("[Meta API] Error fetching live posts:", err instanceof Error ? err.message : String(err));
      return [];
    }
  }

  private mapDocToPost(d: any): InstagramPost {
    const permalink = d.permalink || "";
    const match = permalink.match(/\/(p|reel)\/([a-zA-Z0-9_-]+)/);
    const shortcode = match ? match[2] : (d.post_id || d.id || "");
    const typeStr = d.media_type === "VIDEO" ? "Reel/Video" : d.media_type === "CAROUSEL_ALBUM" ? "Post/Carousel" : "Post/Image";
    const tags = (d.caption || "").match(/#[a-zA-Z0-9_]+/g)?.map((t: string) => t.replace("#", "")) || [];

    if (d.ai_insight) {
      this.setPostInsight(d.post_id || d.id, d.ai_insight);
      if (shortcode) this.setPostInsight(shortcode, d.ai_insight);
    }

    return {
      id: d.post_id || d.id,
      shortcode,
      type: typeStr,
      caption: d.caption || "",
      postUrl: permalink,
      imageUrl: d.image_url || d.media_url || d.thumbnail_url || "",
      likes: d.likes || d.like_count || 0,
      comments: d.comments || d.comments_count || 0,
      views: d.views || 0,
      reach: d.reach || 0,
      saved: d.saved || 0,
      shares: d.shares || 0,
      interactions: d.interactions ?? ((d.likes || 0) + (d.comments || 0) + (d.saved || 0) + (d.shares || 0)),
      publishedAt: d.posted_at || d.timestamp || d.publishedAt || new Date().toISOString(),
      tags,
      aiInsight: d.ai_insight,
    };
  }

  private async saveToDatabase(posts: InstagramPost[]) {
    try {
      const db = await this.dbService.getDb();
      if (!db) return;
      const col = db.collection("instagram_posts");
      for (const p of posts) {
        await col.updateOne(
          { post_id: p.id },
          {
            $set: {
              post_id: p.id,
              shortcode: p.shortcode,
              media_type: p.type === "Reel/Video" ? "VIDEO" : p.type === "Post/Carousel" ? "CAROUSEL_ALBUM" : "IMAGE",
              caption: p.caption,
              permalink: p.postUrl,
              image_url: p.imageUrl,
              likes: p.likes,
              comments: p.comments,
              views: p.views,
              reach: p.reach,
              saved: p.saved,
              shares: p.shares,
              interactions: p.interactions,
              posted_at: p.publishedAt,
              timestamp: new Date().toISOString(),
            },
          },
          { upsert: true }
        );
      }
    } catch {}
  }

  async generateExcel(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = "PT Bumi Rekayasa Mandiri";
    wb.created = new Date();

    const ws = wb.addWorksheet("Data Postingan", {
      views: [{ showGridLines: true }],
    });

    ws.mergeCells("A1:M1");
    const titleCell = ws.getCell("A1");
    titleCell.value = "PT BUMI REKAYASA MANDIRI - LAPORAN ANALITIK KONTEN INSTAGRAM";
    titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF8B6914" } };
    titleCell.alignment = { vertical: "middle", horizontal: "center" };
    ws.getRow(1).height = 32;

    ws.mergeCells("A2:M2");
    const subCell = ws.getCell("A2");
    subCell.value = `Akun: @bumirekayasamandiri   |   Waktu Unduh: ${new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}`;
    subCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFFFFFFF" } };
    subCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF6B5010" } };
    subCell.alignment = { vertical: "middle", horizontal: "center" };
    ws.getRow(2).height = 22;

    ws.getRow(3).height = 8;

    const headers = [
      "No",
      "Format",
      "Tanggal Terbit",
      "Jam (WIB)",
      "Caption Konten",
      "Tayangan (Views)",
      "Jangkauan (Reach)",
      "Suka (Likes)",
      "Komentar",
      "Disimpan (Saved)",
      "Dibagikan (Shares)",
      "Total Interaksi",
      "Tautan Instagram",
    ];
    const headerRow = ws.getRow(4);
    headerRow.values = headers;
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FF334155" } },
        bottom: { style: "medium", color: { argb: "FF0F172A" } },
        right: { style: "thin", color: { argb: "FF334155" } },
      };
    });

    ws.columns = [
      { key: "no", width: 7 },
      { key: "type", width: 14 },
      { key: "date", width: 18 },
      { key: "time", width: 14 },
      { key: "caption", width: 60 },
      { key: "views", width: 20 },
      { key: "reach", width: 20 },
      { key: "likes", width: 16 },
      { key: "comments", width: 15 },
      { key: "saved", width: 18 },
      { key: "shares", width: 18 },
      { key: "interactions", width: 18 },
      { key: "url", width: 22 },
    ];

    if (this.cachedPosts.length === 0) {
      await this.findAll();
    }
    const targetPosts = this.cachedPosts;
    const startRow = 5;

    targetPosts.forEach((p, idx) => {
      const d = new Date(p.publishedAt);
      const dateStr = isNaN(d.getTime())
        ? "-"
        : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
      const timeStr = isNaN(d.getTime())
        ? "-"
        : d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

      const formatLabel =
        p.type.includes("Reel") || p.type.includes("Video")
          ? "Reels"
          : p.type.includes("Carousel")
          ? "Carousel"
          : "Gambar";

      const totalInteractions =
        p.interactions ?? ((p.likes || 0) + (p.comments || 0) + (p.saved || 0) + (p.shares || 0));

      const cleanCaption = (p.caption || "-").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();

      const row = ws.addRow([
        idx + 1,
        formatLabel,
        dateStr,
        timeStr,
        cleanCaption,
        p.views || 0,
        p.reach || 0,
        p.likes || 0,
        p.comments || 0,
        p.saved || 0,
        p.shares || 0,
        totalInteractions,
        "",
      ]);

      row.height = 24;
      const isZebra = idx % 2 === 1;

      row.eachCell((cell, colNumber) => {
        cell.font = { name: "Calibri", size: 10 };
        if (isZebra) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        cell.border = {
          top: { style: "thin", color: { argb: "FFE2E8F0" } },
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } },
        };

        if (colNumber <= 4) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
        } else if (colNumber === 5) {
          cell.alignment = { vertical: "middle", horizontal: "left", wrapText: false };
        } else if (colNumber >= 6 && colNumber <= 12) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
          cell.numFmt = "#,##0";
        } else if (colNumber === 13) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
          if (p.postUrl) {
            cell.value = {
              text: "Buka di Instagram",
              hyperlink: p.postUrl,
            };
            cell.font = { name: "Calibri", size: 10, color: { argb: "FF2563EB" }, underline: true };
          } else {
            cell.value = "-";
          }
        }
      });
    });

    const endRow = startRow + targetPosts.length - 1;
    if (targetPosts.length > 0) {
      const totalRow = ws.addRow([
        "TOTAL KESELURUHAN",
        "",
        "",
        "",
        "",
        { formula: `SUM(F${startRow}:F${endRow})` },
        { formula: `SUM(G${startRow}:G${endRow})` },
        { formula: `SUM(H${startRow}:H${endRow})` },
        { formula: `SUM(I${startRow}:I${endRow})` },
        { formula: `SUM(J${startRow}:J${endRow})` },
        { formula: `SUM(K${startRow}:K${endRow})` },
        { formula: `SUM(L${startRow}:L${endRow})` },
        "",
      ]);

      const totalRowIdx = endRow + 1;
      ws.mergeCells(`A${totalRowIdx}:E${totalRowIdx}`);
      totalRow.height = 26;
      totalRow.eachCell((cell, colNumber) => {
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF1E293B" } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFDF8E8" },
        };
        cell.border = {
          top: { style: "thin", color: { argb: "FF8B6914" } },
          bottom: { style: "double", color: { argb: "FF8B6914" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
        if (colNumber === 1) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
        } else if (colNumber >= 6 && colNumber <= 12) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
          cell.numFmt = "#,##0";
        }
      });

      ws.autoFilter = `A4:M${endRow}`;
    }

    const buffer = await wb.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  async generateCsv(): Promise<string> {
    const headers = ["No", "Post ID", "Shortcode", "Format", "Caption", "Likes", "Komentar", "Disimpan", "Dibagikan", "Views", "Reach", "Interaksi", "URL", "Tanggal Terbit"];
    if (this.cachedPosts.length === 0) {
      await this.findAll();
    }
    const targetPosts = this.cachedPosts;
    const rows = targetPosts.map((p, idx) => [
      idx + 1,
      `"${p.id}"`,
      `"${p.shortcode}"`,
      `"${p.type}"`,
      `"${(p.caption || "").replace(/"/g, '""').replace(/\n/g, ' ')}"`,
      p.likes,
      p.comments,
      p.saved || 0,
      p.shares || 0,
      p.views || 0,
      p.reach || 0,
      p.interactions ?? ((p.likes || 0) + (p.comments || 0) + (p.saved || 0) + (p.shares || 0)),
      p.postUrl,
      p.publishedAt,
    ]);

    return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  }
}
