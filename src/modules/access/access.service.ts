import { Injectable, BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "../../database/database.service";
import { DashboardUser } from "../../common/types/analytics.types";

@Injectable()
export class AccessService {
  constructor(private readonly dbService: DatabaseService) {}

  async getUsers() {
    const db = await this.dbService.getDb();
    if (!db) {
      return { success: true, source: "empty", data: [] };
    }
    const docs = await db.collection("dashboard_users").find({}).toArray();
    const normalized = docs.map((d: any) => ({
      ...d,
      role: d.role === "owner" ? "admin" : d.role,
    }));
    return { success: true, source: "mongodb", data: normalized };
  }

  async createUser(body: { name?: string; email?: string; role?: string; status?: string }) {
    const { name, email, role, status } = body;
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

    const newUser: DashboardUser = {
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: normalizedEmail,
      role: role === "admin" ? "admin" : "marketing",
      status: status === "inactive" ? "inactive" : "active",
      addedAt: new Date().toISOString(),
    };

    await db.collection("dashboard_users").insertOne(newUser);

    return {
      success: true,
      message: `Akses pengguna ${newUser.email} berhasil ditambahkan.`,
      data: newUser,
    };
  }

  async updateUser(body: { id?: string; role?: string; status?: string }) {
    const { id, role, status } = body;
    if (!id) {
      throw new BadRequestException("ID pengguna diperlukan.");
    }

    const db = await this.dbService.getDb();
    if (!db) {
      throw new ServiceUnavailableException("Basis data tidak tersedia.");
    }

    const updateFields: Partial<DashboardUser> = {};
    if (role) {
      updateFields.role = role === "admin" ? "admin" : "marketing";
    }
    if (status) {
      updateFields.status = status === "inactive" ? "inactive" : "active";
    }

    await db.collection("dashboard_users").updateOne({ id }, { $set: updateFields });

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

    await db.collection("dashboard_users").deleteOne({ id });

    return {
      success: true,
      message: "Akses pengguna berhasil dihapus.",
    };
  }
}
