import { Injectable } from "@nestjs/common";
import { PostsService } from "../posts/posts.service";
import { DatabaseService } from "../../database/database.service";
import { PostInsight } from "../../common/types/analytics.types";

export interface ContentIdea {
  priority: string;
  title: string;
  recommendedFormat: string;
  suggestedDay: string;
  hook?: string;
  visualDirection?: string;
  callToAction?: string;
  rationale: string;
  referencePostId?: string;
  referencePostUrl?: string;
}

export interface RecommendationResponse {
  accountScore: string;
  executiveSummary: string;
  nextContentIdeas: ContentIdea[];
}

@Injectable()
export class AnalyticsService {
  private cachedRecommendations: RecommendationResponse | null = null;
  private lastGeneratedTime = 0;
  private readonly ttlMs = 24 * 60 * 60 * 1000;

  constructor(
    private readonly postsService: PostsService,
    private readonly dbService: DatabaseService
  ) {}

  async getSummary(query?: {
    granularity?: "monthly" | "weekly" | "daily";
    startDate?: string;
    endDate?: string;
  }) {
    const { data: rawPosts } = await this.postsService.findAll();

    if (!rawPosts || rawPosts.length === 0) {
      return {
        success: true,
        data: {
          account: "@bumirekayasamandiri",
          totalPosts: 0,
          totalEngagement: 0,
          totalViews: 0,
          totalReach: 0,
          averageLikes: 0,
          averageComments: 0,
          distribution: { carousel: 0, reels: 0, singleImage: 0 },
          formatBreakdown: [],
          weeklyTrend: [],
          timelineTrend: [],
          quadrantData: [],
          topicPerformance: [],
          heatmapMatrix: [],
        },
      };
    }

    let posts = rawPosts;
    if (query?.startDate) {
      const startMs = new Date(query.startDate).getTime();
      if (!isNaN(startMs)) {
        posts = posts.filter((p) => new Date(p.publishedAt).getTime() >= startMs);
      }
    }
    if (query?.endDate) {
      const end = new Date(query.endDate);
      end.setHours(23, 59, 59, 999);
      const endMs = end.getTime();
      if (!isNaN(endMs)) {
        posts = posts.filter((p) => new Date(p.publishedAt).getTime() <= endMs);
      }
    }

    if (posts.length === 0) {
      return {
        success: true,
        data: {
          account: "@bumirekayasamandiri",
          totalPosts: 0,
          totalEngagement: 0,
          totalViews: 0,
          totalReach: 0,
          averageLikes: 0,
          averageComments: 0,
          distribution: { carousel: 0, reels: 0, singleImage: 0 },
          formatBreakdown: [],
          weeklyTrend: [],
          timelineTrend: [],
          quadrantData: [],
          topicPerformance: [],
          heatmapMatrix: [],
        },
      };
    }

    const totalPosts = posts.length;
    let totalLikes = 0;
    let totalComments = 0;
    let totalViews = 0;
    let totalReach = 0;
    let totalInteractions = 0;
    let totalSaved = 0;
    let totalShares = 0;

    let carouselCount = 0;
    let reelsCount = 0;
    let imageCount = 0;

    let carouselLikes = 0;
    let carouselComments = 0;
    let reelsLikes = 0;
    let reelsComments = 0;
    let imageLikes = 0;
    let imageComments = 0;

    const dayBuckets: Record<number, { posts: number; likes: number; comments: number }> = {
      0: { posts: 0, likes: 0, comments: 0 },
      1: { posts: 0, likes: 0, comments: 0 },
      2: { posts: 0, likes: 0, comments: 0 },
      3: { posts: 0, likes: 0, comments: 0 },
      4: { posts: 0, likes: 0, comments: 0 },
      5: { posts: 0, likes: 0, comments: 0 },
      6: { posts: 0, likes: 0, comments: 0 },
    };

    const granularity = query?.granularity || "monthly";
    const timelineMap = new Map<
      string,
      {
        period: string;
        timestamp: number;
        posts: number;
        interactions: number;
        reach: number;
        likes: number;
        comments: number;
        saved: number;
        shares: number;
      }
    >();
    const tagMap = new Map<string, { topic: string; posts: number; saved: number; interactions: number }>();
    const heatMapData: { day: string; slot: string; dayIdx: number; slotIdx: number; totalInteractions: number; posts: number }[] = [];

    const slotLabels = ["08:00 - 11:00", "11:00 - 14:00", "14:00 - 17:00", "17:00 - 21:00"];
    const dayNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    const orderedDayIndices = [1, 2, 3, 4, 5, 6, 0];

    for (const dIdx of orderedDayIndices) {
      for (let sIdx = 0; sIdx < slotLabels.length; sIdx++) {
        heatMapData.push({
          day: dayNames[dIdx],
          slot: slotLabels[sIdx],
          dayIdx: dIdx,
          slotIdx: sIdx,
          totalInteractions: 0,
          posts: 0,
        });
      }
    }

    const quadrantData = posts.map((p) => {
      const pLikes = p.likes || 0;
      const pComments = p.comments || 0;
      const pSaved = p.saved || 0;
      const pShares = p.shares || 0;
      const pReach = p.reach || p.views || (pLikes * 5 + pComments * 8);
      const pInteractions = p.interactions ?? (pLikes + pComments + pSaved + pShares);

      totalLikes += pLikes;
      totalComments += pComments;
      totalSaved += pSaved;
      totalShares += pShares;
      totalViews += p.views || Math.round(pReach * 1.2);
      totalReach += pReach;
      totalInteractions += pInteractions;

      const type = (p.type || "").toLowerCase();
      if (type.includes("reel") || type.includes("video")) {
        reelsCount++;
        reelsLikes += pLikes;
        reelsComments += pComments;
      } else if (type.includes("carousel")) {
        carouselCount++;
        carouselLikes += pLikes;
        carouselComments += pComments;
      } else {
        imageCount++;
        imageLikes += pLikes;
        imageComments += pComments;
      }

      const date = new Date(p.publishedAt);
      if (!isNaN(date.getTime())) {
        const day = date.getDay();
        dayBuckets[day].posts++;
        dayBuckets[day].likes += pLikes;
        dayBuckets[day].comments += pComments;

        let bucketKey = "";
        let bucketLabel = "";
        let bucketTimestamp = 0;

        if (granularity === "daily") {
          bucketKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
          bucketLabel = date.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
          bucketTimestamp = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        } else if (granularity === "weekly") {
          const d = new Date(date);
          const dayOfWeek = (d.getDay() + 6) % 7;
          d.setDate(d.getDate() - dayOfWeek);
          d.setHours(0, 0, 0, 0);
          bucketKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          bucketLabel = `Mg ${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })}`;
          bucketTimestamp = d.getTime();
        } else {
          bucketKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
          bucketLabel = date.toLocaleDateString("id-ID", { month: "short", year: "2-digit" });
          bucketTimestamp = new Date(date.getFullYear(), date.getMonth(), 1).getTime();
        }

        const existingBucket = timelineMap.get(bucketKey) || {
          period: bucketLabel,
          timestamp: bucketTimestamp,
          posts: 0,
          interactions: 0,
          reach: 0,
          likes: 0,
          comments: 0,
          saved: 0,
          shares: 0,
        };
        existingBucket.posts++;
        existingBucket.interactions += pInteractions;
        existingBucket.reach += pReach;
        existingBucket.likes += pLikes;
        existingBucket.comments += pComments;
        existingBucket.saved += pSaved;
        existingBucket.shares += pShares;
        timelineMap.set(bucketKey, existingBucket);

        const hour = date.getHours();
        let slotIndex = 0;
        if (hour < 11) slotIndex = 0;
        else if (hour < 14) slotIndex = 1;
        else if (hour < 17) slotIndex = 2;
        else slotIndex = 3;

        const heatEntry = heatMapData.find((h) => h.dayIdx === day && h.slotIdx === slotIndex);
        if (heatEntry) {
          heatEntry.posts++;
          heatEntry.totalInteractions += pInteractions;
        }
      }

      if (Array.isArray(p.tags) && p.tags.length > 0) {
        for (const tag of p.tags) {
          const cleanTag = tag.trim().replace(/^#/, "");
          if (!cleanTag) continue;
          const curr = tagMap.get(cleanTag) || { topic: cleanTag, posts: 0, saved: 0, interactions: 0 };
          curr.posts++;
          curr.saved += pSaved;
          curr.interactions += pInteractions;
          tagMap.set(cleanTag, curr);
        }
      }

      const saveRate = pReach > 0 ? Number(((pSaved / pReach) * 100).toFixed(2)) : 0;
      const engagementRate = pReach > 0 ? Number(((pInteractions / pReach) * 100).toFixed(2)) : 0;

      let quadrant = "Evaluasi Format";
      if (pReach >= 1000 && saveRate >= 2.0) {
        quadrant = "Konten Bintang";
      } else if (pReach < 1000 && saveRate >= 2.0) {
        quadrant = "Niche B2B Tertarget";
      } else if (pReach >= 1000 && saveRate < 2.0) {
        quadrant = "Jangkauan Luas";
      }

      const cleanCaption = (p.caption || "").replace(/\s+/g, " ").trim();
      const shortTitle = cleanCaption.length > 35 ? `${cleanCaption.slice(0, 32)}...` : cleanCaption || `Post ${p.shortcode}`;

      return {
        id: p.id,
        shortcode: p.shortcode,
        title: shortTitle,
        type: p.type,
        reach: pReach,
        saved: pSaved,
        saveRate,
        engagementRate,
        interactions: pInteractions,
        likes: pLikes,
        comments: pComments,
        shares: pShares,
        quadrant,
      };
    });

    const timelineTrend = Array.from(timelineMap.values())
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(({ period, posts, interactions, reach, likes, comments, saved, shares }) => ({
        period,
        posts,
        interactions,
        reach,
        likes,
        comments,
        saved,
        shares,
      }));

    const topicPerformance = Array.from(tagMap.values())
      .sort((a, b) => b.saved - a.saved)
      .slice(0, 8)
      .map((t) => ({
        ...t,
        avgInteractions: Math.round(t.interactions / t.posts),
      }));

    const maxSlotInteractions = Math.max(...heatMapData.map((h) => h.totalInteractions), 1);
    const heatmapMatrix = heatMapData.map((h) => ({
      day: h.day,
      slot: h.slot,
      posts: h.posts,
      avgInteractions: h.posts > 0 ? Math.round(h.totalInteractions / h.posts) : 0,
      totalInteractions: h.totalInteractions,
      intensity: Math.round((h.totalInteractions / maxSlotInteractions) * 100),
    }));

    const averageLikes = Math.round(totalLikes / totalPosts);
    const averageComments = Math.round(totalComments / totalPosts);

    const formatBreakdown = [
      {
        format: "Carousel Slide",
        count: carouselCount,
        percentage: Math.round((carouselCount / totalPosts) * 100) || 0,
        avgLikes: carouselCount > 0 ? Math.round(carouselLikes / carouselCount) : 0,
        avgComments: carouselCount > 0 ? Math.round(carouselComments / carouselCount) : 0,
        totalLikes: carouselLikes,
        totalComments: carouselComments,
      },
      {
        format: "Video Reels",
        count: reelsCount,
        percentage: Math.round((reelsCount / totalPosts) * 100) || 0,
        avgLikes: reelsCount > 0 ? Math.round(reelsLikes / reelsCount) : 0,
        avgComments: reelsCount > 0 ? Math.round(reelsComments / reelsCount) : 0,
        totalLikes: reelsLikes,
        totalComments: reelsComments,
      },
      {
        format: "Gambar Tunggal",
        count: imageCount,
        percentage: Math.round((imageCount / totalPosts) * 100) || 0,
        avgLikes: imageCount > 0 ? Math.round(imageLikes / imageCount) : 0,
        avgComments: imageCount > 0 ? Math.round(imageComments / imageCount) : 0,
        totalLikes: imageLikes,
        totalComments: imageComments,
      },
    ];

    const weeklyOrder = [1, 2, 3, 4, 5, 6, 0];
    const weeklyTrend = weeklyOrder.map((dayIdx) => {
      const b = dayBuckets[dayIdx];
      return {
        day: dayNames[dayIdx],
        posts: b.posts,
        avgLikes: b.posts > 0 ? Math.round(b.likes / b.posts) : 0,
        avgComments: b.posts > 0 ? Math.round(b.comments / b.posts) : 0,
      };
    });

    return {
      success: true,
      data: {
        account: "@bumirekayasamandiri",
        totalPosts,
        totalLikes,
        totalComments,
        totalSaved,
        totalShares,
        totalViews,
        totalReach,
        totalEngagement: totalInteractions,
        averageLikes,
        averageComments,
        distribution: {
          carousel: carouselCount,
          reels: reelsCount,
          singleImage: imageCount,
        },
        formatBreakdown,
        weeklyTrend,
        timelineTrend,
        quadrantData,
        topicPerformance,
        heatmapMatrix,
      },
    };
  }

  async getRecommendations() {
    if (this.cachedRecommendations && Date.now() - this.lastGeneratedTime < this.ttlMs) {
      return {
        success: true,
        source: "memory_cache",
        data: this.cachedRecommendations,
      };
    }

    const db = await this.dbService.getDb();
    if (db) {
      const savedDoc = await db.collection("analytics_cache").findOne({ key: "gemini_recommendations" });
      if (savedDoc && savedDoc.data) {
        this.cachedRecommendations = savedDoc.data;
        this.lastGeneratedTime = savedDoc.updatedAt ? new Date(savedDoc.updatedAt).getTime() : Date.now();
        return {
          success: true,
          source: "database_cache",
          data: this.cachedRecommendations,
        };
      }
    }

    return this.generateFreshRecommendations();
  }

  private getPostInteractions(post: any): number {
    return post.interactions ?? ((post.likes || 0) + (post.comments || 0) + (post.saved || 0) + (post.shares || 0));
  }

  async generateFreshRecommendations() {
    const { data: posts } = await this.postsService.findAll();
    const sortedPosts = [...posts].sort(
      (a, b) => this.getPostInteractions(b) - this.getPostInteractions(a)
    );
    const topPosts = sortedPosts.slice(0, 3);
    const bottomPosts = sortedPosts.slice(Math.max(3, sortedPosts.length - 2));
    const avgInteractions =
      posts.length > 0
        ? Math.round(posts.reduce((sum, p) => sum + this.getPostInteractions(p), 0) / posts.length)
        : 0;

    const llmResult = await this.callGeminiLLM(topPosts, bottomPosts, posts.length, avgInteractions);
    if (llmResult) {
      const topIds = new Set(topPosts.map((p) => p.id));
      const bottomIds = new Set(bottomPosts.map((p) => p.id));
      const normalizedIdeas = (llmResult.nextContentIdeas || []).map((idea: ContentIdea) => {
        let priority = idea.priority;
        if (idea.referencePostId && topIds.has(idea.referencePostId)) {
          priority = "Tinggi";
        } else if (idea.referencePostId && bottomIds.has(idea.referencePostId)) {
          priority = "Optimalisasi";
        } else if (priority !== "Tinggi" && priority !== "Sedang" && priority !== "Optimalisasi") {
          priority = "Sedang";
        }
        return { ...idea, priority };
      });

      this.cachedRecommendations = {
        accountScore: llmResult.accountScore || "88/100 (Optimal)",
        executiveSummary: llmResult.executiveSummary || "",
        nextContentIdeas: normalizedIdeas,
      };
      this.lastGeneratedTime = Date.now();

      const db = await this.dbService.getDb();
      if (db) {
        await db.collection("analytics_cache").updateOne(
          { key: "gemini_recommendations" },
          {
            $set: {
              key: "gemini_recommendations",
              data: this.cachedRecommendations,
              updatedAt: new Date().toISOString(),
            },
          },
          { upsert: true }
        );
      }

      if (Array.isArray(llmResult.postInsights)) {
        for (const item of llmResult.postInsights) {
          if (item.postId) {
            this.postsService.setPostInsight(item.postId, {
              rating: item.rating || "Baik",
              summary: item.summary || "",
              strength: item.strength || "",
              weakness: item.weakness || "",
              recommendation: item.recommendation || "",
            });
          }
        }
      }

      return {
        success: true,
        source: "gemini_llm",
        message: "Model LLM Gemini berhasil merumuskan rekomendasi strategi konten baru.",
        data: this.cachedRecommendations,
      };
    }

    return {
      success: false,
      source: "gemini_llm_error",
      message: "Gagal mendapatkan respon rekomendasi dari model LLM Gemini.",
      data: this.cachedRecommendations,
    };
  }

  async getPostInsight(postId: string): Promise<{ success: boolean; data: PostInsight | null; message?: string }> {
    let insight = this.postsService.getPostInsight(postId);
    if (insight) {
      return { success: true, data: insight };
    }

    const post = await this.postsService.findOne(postId);
    if (!post) {
      return { success: false, data: null, message: "Postingan tidak ditemukan." };
    }

    const db = await this.dbService.getDb();
    if (db) {
      const doc = await db.collection("instagram_posts").findOne({
        $or: [{ post_id: post.id }, { shortcode: post.shortcode }, { id: post.id }],
        ai_insight: { $exists: true },
      });
      if (doc && doc.ai_insight) {
        this.postsService.setPostInsight(post.id, doc.ai_insight);
        this.postsService.setPostInsight(post.shortcode, doc.ai_insight);
        return { success: true, data: doc.ai_insight };
      }
    }

    const aiInsight = await this.callGeminiForSinglePost(post);
    if (aiInsight) {
      this.postsService.setPostInsight(post.id, aiInsight);
      this.postsService.setPostInsight(post.shortcode, aiInsight);
      if (db) {
        await db.collection("instagram_posts").updateOne(
          { $or: [{ post_id: post.id }, { shortcode: post.shortcode }, { id: post.id }] },
          { $set: { ai_insight: aiInsight, ai_insight_at: new Date().toISOString() } }
        );
      }
      return { success: true, data: aiInsight };
    }

    return { success: false, data: null, message: "Evaluasi AI belum dapat diproses." };
  }

  private async callGeminiForSinglePost(post: any): Promise<PostInsight | null> {
    const url = process.env.GEMINI_ROUTER_URL;
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL;
    if (!url || !apiKey || !model) {
      console.warn("[Gemini] GEMINI_ROUTER_URL, GEMINI_API_KEY, atau GEMINI_MODEL belum diisi di .env");
      return null;
    }

    const promptText = `Kamu adalah Content Strategist & Analis Media Sosial untuk PT Bumi Rekayasa Mandiri (@bumirekayasamandiri - kontraktor spesialis konstruksi pabrik, MEP, penangkal petir, grounding & HVAC industri di Karawang/Cikarang).
Tugas: Berikan evaluasi analitik mendalam dan objektif terhadap satu postingan Instagram ini:

Format: ${post.type || "Postingan"}
Metrik: ${post.likes || 0} likes, ${post.comments || 0} komentar, ${post.views || 0} views, ${post.reach || 0} reach, ${post.saved || 0} saved, ${post.shares || 0} shares, ${post.interactions || 0} interaksi
Tanggal Publikasi: ${post.publishedAt || "-"}
Caption: "${post.caption || ""}"
Tags: ${(post.tags || []).join(", ") || "-"}

Instruksi:
1. Evaluasi WAJIB spesifik mengacu pada teks caption, visual gambar/cover video yang terlampir (layout grafis, kontras, kejelasan pekerjaan teknis/lapangan), dan data performa postingan ini. DILARANG menggunakan kalimat umum atau template statis.
2. Format penyampaian:
   - "summary": 1-2 kalimat ringkas performa dan evaluasi inti.
   - "strength": Tulis dalam poin-poin konkret dipisahkan tanda titik.
   - "weakness": Tulis dalam poin-poin kelemahan spesifik dipisahkan tanda titik.
   - "recommendation": Pecah saran per divisi/kategori kerja: "Visual: [rekomendasi visual konkret]. Layout: [rekomendasi tata letak jika ada]. Caption: [rekomendasi narasi/hook]. CTA: [rekomendasi call to action terarah]."
3. Berikan output HANYA dalam JSON valid tanpa markdown atau teks pengantar:
{
  "rating": "Sangat Baik" | "Baik" | "Cukup Baik" | "Perlu Peningkatan" | "Kurang Efektif",
  "summary": "Analisis ringkas performa, visual gambar/video, dan relevansi pesan konten ini secara faktual",
  "strength": "Poin kelebihan nyata materi teknis, visual proyek, atau relevansi industri",
  "weakness": "Poin kelemahan spesifik seperti kualitas visual, layout, pesan, atau CTA",
  "recommendation": "Visual: ... Layout: ... Caption: ... CTA: ..."
}`;

    const userContent: any[] = [{ type: "text", text: promptText }];

    if (post.imageUrl) {
      try {
        const imgRes = await fetch(post.imageUrl, { signal: AbortSignal.timeout(8000) });
        if (imgRes.ok) {
          const buffer = await imgRes.arrayBuffer();
          const base64 = Buffer.from(buffer).toString("base64");
          const mimeType = imgRes.headers.get("content-type") || "image/jpeg";
          userContent.push({
            type: "image_url",
            image_url: {
              url: `data:${mimeType};base64,${base64}`,
            },
          });
        }
      } catch {}
    }

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: userContent }],
          temperature: 0.2,
          max_tokens: 4096,
          stream: false,
        }),
      });

      if (!res.ok) {
        console.warn("[Gemini] Single post API error:", res.status, await res.text());
        return null;
      }
      const json = await res.json();
      const choice = json.choices?.[0];
      const rawContent = choice?.message?.content || "";
      const firstBrace = rawContent.indexOf("{");
      const lastBrace = rawContent.lastIndexOf("}");
      if (firstBrace === -1 || lastBrace === -1) {
        console.warn("[Gemini] Single post invalid JSON output, finish_reason:", choice?.finish_reason);
        return null;
      }
      const jsonStr = rawContent.substring(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(jsonStr);
      if (!parsed.rating || !parsed.summary || !parsed.strength || !parsed.weakness || !parsed.recommendation) {
        console.warn("[Gemini] Single post incomplete fields:", Object.keys(parsed));
        return null;
      }
      return {
        rating: String(parsed.rating),
        summary: String(parsed.summary),
        strength: String(parsed.strength),
        weakness: String(parsed.weakness),
        recommendation: String(parsed.recommendation),
      };
    } catch (err) {
      console.error("[Gemini] Single post exception:", err);
      return null;
    }
  }

  private async callGeminiLLM(
    topPosts: any[],
    bottomPosts: any[],
    totalCount: number,
    avgInteractions: number
  ): Promise<any | null> {
    const url = process.env.GEMINI_ROUTER_URL;
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL;
    if (!url || !apiKey || !model) {
      console.warn("[Gemini] GEMINI_ROUTER_URL, GEMINI_API_KEY, atau GEMINI_MODEL belum diisi di .env");
      return null;
    }

    const formatPostSummary = (p: any, i: number) =>
      `${i + 1}. [ID: ${p.id}] Format: ${p.type} | Likes: ${p.likes || 0} | Comments: ${p.comments || 0} | Saved: ${p.saved || 0} | Shares: ${p.shares || 0} | Reach: ${p.reach || 0} | Views: ${p.views || 0} | Total Interaksi: ${this.getPostInteractions(p)} | URL: ${p.postUrl} | Caption: "${p.caption || ""}"`;

    const promptText = `Kamu adalah Content Strategist & Media Specialist untuk tim Marketing PT Bumi Rekayasa Mandiri (@bumirekayasamandiri - konstruksi pabrik, MEP, penangkal petir & grounding).
Fokus utama: Membuat konten yang ramai jangkauan (views & reach tinggi) dan memancing interaksi komentar dari kalangan industri pabrik.
Total post dipantau: ${totalCount}. Rata-rata total interaksi akun: ${avgInteractions}.

Top 3 Konten Terbaik:
${topPosts.map(formatPostSummary).join("\n")}

Sample Konten Terbawah:
${bottomPosts.map(formatPostSummary).join("\n")}

Tugas:
1. Berikan skor akun (format: "XX/100 (Keterangan)").
2. Buat Executive Summary analitik akun dalam 1-2 kalimat ringkas berbasis data riil.
3. Rumuskan 4 ide konten siap produksi untuk tim marketing/kreator BRM:
   - priority: Tetapkan berdasarkan aturan berikut:
     * "Tinggi" jika ide mereplikasi pola unggahan acuan dari Top 3 Konten Terbaik (total interaksi >= rata-rata ${avgInteractions}).
     * "Optimalisasi" jika ide memperbaiki kelemahan unggahan acuan dari Sample Konten Terbawah (total interaksi < rata-rata ${avgInteractions}).
     * "Sedang" jika ide merupakan variasi topik atau format baru di luar acuan langsung terbaik/terbawah.
   - title: Judul topik konkret pekerjaan teknis lapangan/pabrik
   - recommendedFormat: "Video Reels" atau "Carousel Slide"
   - suggestedDay: Hari dan jam terbaik publikasi
   - hook: Kalimat pembuka 3 detik pertama untuk menahan scroll audiens
   - visualDirection: Panduan adegan kamera konkret di proyek (shot 1, shot 2, shot 3)
   - callToAction: Pertanyaan atau pemantik diskusi spesifik di akhir konten/caption untuk memancing komentar
   - rationale: Alasan analitik berbasis bukti performa membandingkan data konten terbaik vs terbawah di atas
   - referencePostId: ID postingan acuan
   - referencePostUrl: URL postingan acuan

Respon WAJIB HANYA dalam format JSON valid tanpa pembungkus teks lain:
{
  "accountScore": "48/100 (Perlu Peningkatan)",
  "executiveSummary": "...",
  "nextContentIdeas": [
    {
      "priority": "Tinggi",
      "title": "...",
      "recommendedFormat": "Video Reels",
      "suggestedDay": "Jumat (Pukul 11.30 WIB)",
      "hook": "...",
      "visualDirection": "...",
      "callToAction": "...",
      "rationale": "...",
      "referencePostId": "...",
      "referencePostUrl": "..."
    }
  ]
}`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: promptText }],
          temperature: 0.3,
          max_tokens: 8192,
          stream: false,
        }),
      });

      if (!res.ok) {
        console.error("[Gemini] API error:", res.status, await res.text());
        return null;
      }
      const json = await res.json();
      const choice = json.choices?.[0];
      const rawContent = choice?.message?.content || "";
      const firstBrace = rawContent.indexOf("{");
      const lastBrace = rawContent.lastIndexOf("}");
      if (firstBrace === -1 || lastBrace === -1) {
        console.warn("[Gemini] Recommendations invalid JSON output, finish_reason:", choice?.finish_reason);
        return null;
      }
      const jsonStr = rawContent.substring(firstBrace, lastBrace + 1);
      return JSON.parse(jsonStr);
    } catch (err) {
      console.error("[Gemini] Exception during call:", err);
      return null;
    }
  }
}
