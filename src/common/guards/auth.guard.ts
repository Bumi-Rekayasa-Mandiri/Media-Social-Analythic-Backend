import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from "@nestjs/common";
import { verifySignedToken } from "../../modules/auth/token.util";

@Injectable()
export class AuthGuard implements CanActivate {
  private getSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error("JWT_SECRET wajib diisi di file .env");
    }
    return secret;
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers["authorization"];

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Akses ditolak. Token autentikasi tidak ditemukan.");
    }

    const token = authHeader.replace("Bearer ", "").trim();
    const payload = verifySignedToken<any>(token, this.getSecret());

    if (!payload || payload.tokenType !== "access") {
      throw new UnauthorizedException("Sesi tidak valid atau telah kedaluwarsa.");
    }

    request.user = payload;
    return true;
  }
}
