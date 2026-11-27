import { Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { AuthGuard } from "../../common/guards/auth.guard";

@Controller("analytics")
@UseGuards(AuthGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get("summary")
  getSummary(
    @Query("granularity") granularity?: "monthly" | "weekly" | "daily",
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string
  ) {
    return this.analyticsService.getSummary({ granularity, startDate, endDate });
  }

  @Get("recommendations")
  getRecommendations() {
    return this.analyticsService.getRecommendations();
  }

  @Post("generate")
  generateRecommendations() {
    return this.analyticsService.generateFreshRecommendations();
  }

  @Get("posts/:postId/insight")
  getPostInsight(@Param("postId") postId: string) {
    return this.analyticsService.getPostInsight(postId);
  }
}
