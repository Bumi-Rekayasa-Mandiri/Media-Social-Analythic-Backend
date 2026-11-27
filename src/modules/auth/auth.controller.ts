import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  Headers,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setRefreshCookie(res: Response, token: string) {
    res.cookie("brm_refresh_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie("brm_refresh_token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
    });
  }

  @Post("google")
  async loginWithGoogle(
    @Body() body: any,
    @Res({ passthrough: true }) res: Response
  ) {
    const result = await this.authService.authenticateGoogle(body);
    this.setRefreshCookie(res, result.refreshToken);
    return {
      success: true,
      user: result.user,
      accessToken: result.accessToken,
      message: result.message,
    };
  }

  @Post("refresh")
  async refreshToken(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response
  ) {
    const token = req.cookies?.["brm_refresh_token"];
    const result = await this.authService.refreshAccessToken(token);
    this.setRefreshCookie(res, result.refreshToken);
    return {
      success: true,
      user: result.user,
      accessToken: result.accessToken,
    };
  }

  @Post("logout")
  logout(@Res({ passthrough: true }) res: Response) {
    this.clearRefreshCookie(res);
    return {
      success: true,
      message: "Berhasil keluar.",
    };
  }

  @Get("me")
  getMe(@Headers("authorization") authHeader?: string) {
    const user = this.authService.getUserFromAccessToken(authHeader);
    if (!user) {
      throw new UnauthorizedException("Sesi tidak valid.");
    }
    return {
      success: true,
      user,
    };
  }
}
