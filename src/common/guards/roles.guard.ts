import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from "@nestjs/common";

export const RolesGuard = (allowedRoles: string[]) => {
  @Injectable()
  class RoleGuardMixin implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest();
      const user = request.user;

      if (!user || !user.role || !allowedRoles.includes(user.role)) {
        throw new ForbiddenException(
          `Akses ditolak. Endpoint ini hanya dapat diakses oleh peran: ${allowedRoles.join(", ")}.`
        );
      }

      return true;
    }
  }

  return RoleGuardMixin;
};
