import type { Village } from '../entities/village.entities';
import { stateName } from '../reference/indian-states';

/** Public village information (safe for anonymous spectators). */
export function toVillageSummary(v: Village) {
  return {
    id: v.id,
    name: v.name,
    stateCode: v.stateCode,
    stateName: stateName(v.stateCode),
    districtCode: v.districtCode,
    district: v.district,
    mandalCode: v.mandalCode,
    mandal: v.mandal,
    gramPanchayat: v.gramPanchayat,
    pinCode: v.pinCode,
    status: v.status,
    createdAt: v.createdAt,
  };
}

export function toVillageDetail(v: Village) {
  return {
    ...toVillageSummary(v),
    latitude: v.latitude,
    longitude: v.longitude,
    description: v.description,
    imageUrl: v.imageUrl,
    membersCanAddPlayers: v.membersCanAddPlayers,
    statusReason: v.status === 'ACTIVE' ? null : v.statusReason,
    duplicateOfVillageId: v.duplicateOfVillageId,
    updatedAt: v.updatedAt,
  };
}

/** Next steps offered when a user tries to register a village that already exists. */
export const EXISTING_VILLAGE_ACTIONS = ['REQUEST_MEMBERSHIP', 'REQUEST_ADMIN_ACCESS', 'REPORT_OWNERSHIP_ISSUE'] as const;
