import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DatabaseService } from "../../database/database.service";
import { createSignedToken, verifySignedToken } from "./token.util";

export interface AuthUser {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string;
  role: "admin" | "marketing";
}

@Injectable()
export class AuthService {
  private readonly accessExpiryMs = 15 * 60 * 1000;
  private readonly refreshExpiryMs = 7 * 24 * 60 * 60 * 1000;

  constructor(private readonly dbService: DatabaseService) {}

  private getSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error("JWT_SECRET wajib diisi di file .env");
    }
    return secret;
  }

  private getAdminEmails(): string[] {
    const raw = process.env.ADMIN_EMAILS;
    if (!raw) return [];
    return raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  }

  generateTokens(user: AuthUser) {
    const secret = this.getSecret();
    const accessToken = createSignedToken(
      {
        ...user,
        tokenType: "access",
        exp: Date.now() + this.accessExpiryMs,
      },
      secret
    );

    const refreshToken = createSignedToken(
      {
        userId: user.userId,
        email: user.email,
        role: user.role,
        name: user.name,
        avatarUrl: user.avatarUrl,
        tokenType: "refresh",
        exp: Date.now() + this.refreshExpiryMs,
      },
      secret
    );

    return { accessToken, refreshToken };
  }

  async authenticateGoogle(body: { idToken?: string }) {
    const idToken = body?.idToken;
    if (!idToken) {
      throw new UnauthorizedException("Token Google tidak ditemukan.");
    }

    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    if (!googleClientId) {
      throw new Error("GOOGLE_CLIENT_ID wajib diisi di file .env");
    }

    let payload: any;
    try {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!verifyRes.ok) {
        throw new UnauthorizedException("Token Google tidak valid atau telah kedaluwarsa.");
      }
      payload = await verifyRes.json();
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException("Gagal memverifikasi token Google.");
    }

    const isEmailVerified = payload.email_verified === "true" || payload.email_verified === true;
    if (!payload?.email || !isEmailVerified || payload.aud !== googleClientId) {
      throw new UnauthorizedException("Verifikasi akun Google gagal.");
    }

    const userEmail = String(payload.email).trim().toLowerCase();
    const userName = String(payload.name || userEmail.split("@")[0]);
    const userAvatar = String(payload.picture || "");

    const adminEmails = this.getAdminEmails();
    const isEnvAdmin = adminEmails.includes(userEmail);
    let assignedRole: "admin" | "marketing" = "marketing";

    const db = await this.dbService.getDb();
    if (!db) {
      if (!isEnvAdmin) {
        console.warn(
          `[Auth] Login ditolak untuk ${userEmail}: MongoDB tidak tersedia dan email tidak terdaftar di ADMIN_EMAILS (jumlah=${adminEmails.length}).`
        );
        throw new ServiceUnavailableException(
          "Layanan basis data tidak tersedia. Hubungi Admin untuk memeriksa koneksi MongoDB."
        );
      }
      assignedRole = "admin";
    } else {
      const existing = await db.collection("dashboard_users").findOne({ email: userEmail });
      if (existing) {
        if (existing.status === "inactive") {
          throw new ForbiddenException("Akun Anda berstatus nonaktif. Hubungi Admin.");
        }
        assignedRole =
          isEnvAdmin || existing.role === "admin" || existing.role === "owner"
            ? "admin"
            : "marketing";
        await db.collection("dashboard_users").updateOne(
          { email: userEmail },
          {
            $set: {
              role: assignedRole,
              name: userName,
              avatarUrl: userAvatar,
              lastLoginAt: new Date().toISOString(),
            },
          }
        );
      } else if (isEnvAdmin) {
        await db.collection("dashboard_users").insertOne({
          id: `usr-${Date.now()}`,
          name: userName,
          email: userEmail,
          role: "admin",
          status: "active",
          avatarUrl: userAvatar,
          addedAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString(),
        });
        assignedRole = "admin";
      } else {
        throw new ForbiddenException(
          "Akun Google Anda belum terdaftar. Hubungi Admin untuk mendapatkan akses."
        );
      }
    }

    const user: AuthUser = {
      userId: `brm-${Buffer.from(userEmail).toString("hex").slice(0, 10)}`,
      name: userName,
      email: userEmail,
      avatarUrl: userAvatar,
      role: assignedRole,
    };

    const tokens = this.generateTokens(user);

    return {
      success: true,
      user,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      message: `Berhasil masuk dengan peran ${assignedRole.toUpperCase()}.`,
    };
  }

  async refreshAccessToken(token: string) {
    if (!token) {
      throw new UnauthorizedException("Sesi login berakhir. Silakan login kembali.");
    }

    const payload = verifySignedToken<AuthUser & { tokenType: string }>(token, this.getSecret());
    if (!payload || payload.tokenType !== "refresh") {
      throw new UnauthorizedException("Refresh token tidak valid atau sudah kedaluwarsa.");
    }

    const adminEmails = this.getAdminEmails();
    const isEnvAdmin = adminEmails.includes(payload.email.toLowerCase());
    let resolvedRole: "admin" | "marketing" =
      isEnvAdmin || payload.role === "admin" || (payload.role as string) === "owner"
        ? "admin"
        : "marketing";

    const db = await this.dbService.getDb();
    if (db) {
      const existing = await db.collection("dashboard_users").findOne({ email: payload.email });
      if (!existing && !isEnvAdmin) {
        throw new ForbiddenException("Akses akun telah dicabut.");
      }
      if (existing && existing.status === "inactive") {
        throw new ForbiddenException("Akun Anda berstatus nonaktif.");
      }
      if (existing) {
        resolvedRole =
          isEnvAdmin || existing.role === "admin" || existing.role === "owner"
            ? "admin"
            : "marketing";
      }
    }

    const user: AuthUser = {
      userId: payload.userId,
      name: payload.name,
      email: payload.email,
      avatarUrl: payload.avatarUrl,
      role: resolvedRole,
    };

    const tokens = this.generateTokens(user);

    return {
      success: true,
      user,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  getUserFromAccessToken(authHeader?: string): AuthUser | null {
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.replace("Bearer ", "").trim();
    const payload = verifySignedToken<AuthUser & { tokenType: string }>(token, this.getSecret());
    if (!payload || payload.tokenType !== "access") return null;

    const normalizedRole: "admin" | "marketing" =
      payload.role === "admin" || (payload.role as string) === "owner" ? "admin" : "marketing";

    return {
      userId: payload.userId,
      name: payload.name,
      email: payload.email,
      avatarUrl: payload.avatarUrl,
      role: normalizedRole,
    };
  }
}
