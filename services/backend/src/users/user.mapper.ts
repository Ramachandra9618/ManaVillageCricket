import { maskPhone } from '../auth/phone';
import type { User } from '../entities/user.entities';

/** The user's own view of their account (includes their phone number). */
export function toUserDto(user: User) {
  return {
    id: user.id,
    phone: user.phoneE164,
    fullName: user.fullName,
    email: user.email,
    profileImageUrl: user.profileImageUrl,
    status: user.status,
    profileComplete: !!user.fullName,
    pinSet: !!user.pinSetAt,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

/** Platform-admin view: phone masked (support can still search by the full number). */
export function toAdminUserDto(user: User, roles: string[] = []) {
  return {
    id: user.id,
    phoneMasked: maskPhone(user.phoneE164),
    fullName: user.fullName,
    email: user.email,
    status: user.status,
    roles,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

/** What other users may see about someone. Never includes phone or email. */
export function toPublicUserDto(user: Pick<User, 'id' | 'fullName'>) {
  return { id: user.id, displayName: user.fullName ?? 'Unnamed user' };
}
