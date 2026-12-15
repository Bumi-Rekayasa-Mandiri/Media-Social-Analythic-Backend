export interface PostInsight {
  rating: string;
  summary: string;
  strength: string;
  weakness: string;
  recommendation: string;
}

export interface InstagramPost {
  id: string;
  shortcode: string;
  type: "Reel/Video" | "Post/Carousel" | "Post/Image" | string;
  caption: string;
  postUrl: string;
  imageUrl: string;
  likes: number;
  comments: number;
  views?: number;
  reach?: number;
  saved?: number;
  shares?: number;
  interactions?: number;
  publishedAt: string;
  tags: string[];
  aiInsight?: PostInsight;
}

export interface DashboardUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "marketing";
  status: "active" | "inactive";
  whatsappNumber?: string;
  receiveDailyReport?: boolean;
  avatarUrl?: string;
  addedAt: string;
  lastLoginAt?: string;
}
