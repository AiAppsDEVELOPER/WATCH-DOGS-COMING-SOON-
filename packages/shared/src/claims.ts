// Apex Watch Dogs v2 — what is stamped on each user's sign-in token.
// Security rules read these instead of looking the user up (saves a billed read on every check).
// Only Cloud Functions set them (admin.setCustomUserClaims); a phone can never change its own.
// Firebase caps custom claims at 1000 bytes, so a user is limited to MAX_SITE_IDS properties.

import { ALL_SITES_ROLES, MANAGING_ROLES, STAFF_ROLES, type Role } from './constants.js';

export const MAX_SITE_IDS = 40;

export interface AwdClaims {
  /** company id */
  cid: string;
  role: Role;
  /** assigned property ids; empty for admin/manager, who see every property */
  sites: string[];
  /** bumped when access changes, so open apps know to refresh their token */
  cv: number;
}

export function isAwdClaims(x: unknown): x is AwdClaims {
  if (!x || typeof x !== 'object') return false;
  const c = x as Record<string, unknown>;
  return (
    typeof c.cid === 'string' &&
    typeof c.role === 'string' &&
    Array.isArray(c.sites) &&
    c.sites.every((s) => typeof s === 'string') &&
    typeof c.cv === 'number'
  );
}

export function buildClaims(input: { cid: string; role: Role; siteIds: string[]; cv: number }): AwdClaims {
  const allSites = ALL_SITES_ROLES.includes(input.role);
  const sites = allSites ? [] : [...new Set(input.siteIds)].sort();
  if (sites.length > MAX_SITE_IDS) {
    throw new Error(`A user can be assigned to at most ${MAX_SITE_IDS} properties (got ${sites.length}).`);
  }
  if (input.role === 'officer' && sites.length > 1) {
    throw new Error('Officers are locked to one post. Assign exactly one property.');
  }
  const claims: AwdClaims = { cid: input.cid, role: input.role, sites, cv: input.cv };
  if (JSON.stringify(claims).length > 950) throw new Error('Too many properties for one user.');
  return claims;
}

export const canSeeAllSites = (c: AwdClaims) => ALL_SITES_ROLES.includes(c.role);
export const isOnSite = (c: AwdClaims, siteId: string) => canSeeAllSites(c) || c.sites.includes(siteId);
export const isStaffOn = (c: AwdClaims, siteId: string) => STAFF_ROLES.includes(c.role) && c.sites.includes(siteId);
export const canManage = (c: AwdClaims, siteId: string) =>
  MANAGING_ROLES.includes(c.role) && isOnSite(c, siteId);
