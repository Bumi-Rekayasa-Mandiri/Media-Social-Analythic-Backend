import { Injectable, BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { Db } from "mongodb";
import { DatabaseService } from "../../database/database.service";
import { DashboardUser } from "../../common/types/analytics.types";

@Injectable()
export class AccessService {
  constructor(private readonly dbService: DatabaseService) {}

  private normalizeWhatsappNumber(raw?: string): string {
    if (!raw) return "";
    let digits = String(raw).replace(/[^0-9]/g, "");
    if (!digits) return "";
    if (digits.startsWith("0")) {
      digits = `62${digits.slice(1)}`;
    } else if (digits.startsWith("8")) {
      digits = `62${digits}`;
    }
    if (digits.length < 9 || digits.length > 15) {
      throw new BadRequestException("Format nomor WhatsApp tidak valid (gunakan 9-15 digit, misal 6281234567890).");
    }
    return digits;
  }

  private async syncBotAccess(db: Db, user: DashboardUser, previousWhatsappNumber?: string) {
    const botAccessCol = db.collection("bot_access");
    if (previousWhatsappNumber && previousWhatsappNumber !== user.whatsappNumber) {
      await botAccessCol.deleteMany({
        type: "user",
        $or: [{ dashboard_user_id: user.id }, { target_id: previousWhatsappNumber }],
      });
    }

    if (!user.whatsappNumber) {
      await botAccessCol.deleteMany({ type: "user", dashboard_user_id: user.id });
      return;
    }

    const isActive = user.status === "active";
    await botAccessCol.updateOne(
      { type: "user", target_id: user.whatsappNumber },
      {
        $set: {
          type: "user",
          target_id: user.whatsappNumber,
          name: user.name,
          email: user.email,
          role: user.role,
          dashboard_user_id: user.id,
          is_active: isActive,
          receive_daily_report: isActive && Boolean(user.receiveDailyReport),
          updated_at: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  }

  async getUsers() {
    const db = await this.dbService.getDb();
    if (!db) {
      return { success: true, source: "empty", data: [] };
    }
    const docs = await db.collection("dashboard_users").find({}).toArray();
    const normalized = docs.map((d: any) => ({
      ...d,
      role: d.role === "owner" ? "admin" : d.role,
      whatsappNumber: d.whatsappNumber || "",
      receiveDailyReport: Boolean(d.receiveDailyReport),
    }));
    return { success: true, source: "mongodb", data: normalized };
  }

  async createUser(body: {
    name?: string;
    email?: string;
    role?: string;
    status?: string;
    whatsappNumber?: string;
    receiveDailyReport?: boolean;
  }) {
    const { name, email, role, status, whatsappNumber, receiveDailyReport } = body;
    if (!email || !name) {
      throw new BadRequestException("Nama dan email wajib diisi.");
    }

    const db = await this.dbService.getDb();
    if (!db) {
      throw new ServiceUnavailableException("Basis data tidak tersedia.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await db.collection("dashboard_users").findOne({ email: normalizedEmail });
    if (existing) {
      throw new BadRequestException(`Email ${normalizedEmail} sudah terdaftar.`);
    }

    const normalizedWa = this.normalizeWhatsappNumber(whatsappNumber);
    if (receiveDailyReport && !normalizedWa) {
      throw new BadRequestException("Nomor WhatsApp wajib diisi untuk mengaktifkan laporan harian.");
    }

    const newUser: DashboardUser = {
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: normalizedEmail,
      role: role === "admin" ? "admin" : "marketing",
      status: status === "inactive" ? "inactive" : "active",
      whatsappNumber: normalizedWa,
      receiveDailyReport: Boolean(normalizedWa && receiveDailyReport),
      addedAt: new Date().toISOString(),
    };

    await db.collection("dashboard_users").insertOne(newUser);
    await this.syncBotAccess(db, newUser);

    return {
      success: true,
      message: `Akses pengguna ${newUser.email} berhasil ditambahkan.`,
      data: newUser,
    };
  }

  async updateUser(body: {
    id?: string;
    name?: string;
    role?: string;
    status?: string;
    whatsappNumber?: string;
    receiveDailyReport?: boolean;
  }) {
    const { id, name, role, status, whatsappNumber, receiveDailyReport } = body;
    if (!id) {
      throw new BadRequestException("ID pengguna diperlukan.");
    }

    const db = await this.dbService.getDb();
    if (!db) {
      throw new ServiceUnavailableException("Basis data tidak tersedia.");
    }

    const existing = await db.collection("dashboard_users").findOne({ id });
    if (!existing) {
      throw new BadRequestException("Pengguna tidak ditemukan.");
    }

    const updateFields: Partial<DashboardUser> = {};
    if (typeof name === "string" && name.trim()) {
      updateFields.name = name.trim();
    }
    if (role) {
      updateFields.role = role === "admin" ? "admin" : "marketing";
    }
    if (status) {
      updateFields.status = status === "inactive" ? "inactive" : "active";
    }
    if (whatsappNumber !== undefined) {
      updateFields.whatsappNumber = this.normalizeWhatsappNumber(whatsappNumber);
    }

    const nextWa =
      updateFields.whatsappNumber !== undefined
        ? updateFields.whatsappNumber
        : existing.whatsappNumber || "";

    if (receiveDailyReport !== undefined) {
      if (receiveDailyReport && !nextWa) {
        throw new BadRequestException("Nomor WhatsApp wajib diisi untuk mengaktifkan laporan harian.");
      }
      updateFields.receiveDailyReport = Boolean(nextWa && receiveDailyReport);
    } else if (whatsappNumber !== undefined && !nextWa) {
      updateFields.receiveDailyReport = false;
    }

    await db.collection("dashboard_users").updateOne({ id }, { $set: updateFields });

    const updatedUser: DashboardUser = {
      id: existing.id,
      name: updateFields.name ?? existing.name,
      email: existing.email,
      role: updateFields.role ?? (existing.role === "owner" ? "admin" : existing.role),
      status: updateFields.status ?? existing.status,
      whatsappNumber: nextWa,
      receiveDailyReport:
        updateFields.receiveDailyReport !== undefined
          ? updateFields.receiveDailyReport
          : Boolean(existing.receiveDailyReport),
      addedAt: existing.addedAt,
    };

    await this.syncBotAccess(db, updatedUser, existing.whatsappNumber);

    return {
      success: true,
      message: "Data akses pengguna berhasil diperbarui.",
    };
  }

  async deleteUser(id: string) {
    if (!id) {
      throw new BadRequestException("ID pengguna diperlukan.");
    }

    const db = await this.dbService.getDb();
    if (!db) {
      throw new ServiceUnavailableException("Basis data tidak tersedia.");
    }

    const existing = await db.collection("dashboard_users").findOne({ id });
    await db.collection("dashboard_users").deleteOne({ id });
    if (existing) {
      await db.collection("bot_access").deleteMany({
        type: "user",
        $or: [
          { dashboard_user_id: id },
          ...(existing.whatsappNumber ? [{ target_id: existing.whatsappNumber }] : []),
        ],
      });
    }

    return {
      success: true,
      message: "Akses pengguna berhasil dihapus.",
    };
  }
}
