export const betaMe = '/beta/me';
export const betaMyMusic = betaMe + '/music';
export const betaMyProfile = betaMe + '/profile';
export const betaAppearance = betaMe + '/appearance';

/** Personal editing may return only to an existing Beta destination. */
export function betaPersonalReturn(value: unknown, fallback = betaMe) {
  if (typeof value !== 'string' || /[\\\u0000-\u0020]/.test(value)) return fallback;
  return /^\/beta\/(?:me(?:\/(?:music|profile|appearance))?|activities(?:\/(?:drafts\/[^/?#]+\/edit|[^/?#]+(?:\/edit)?))?)(?:\?[^#]*)?(?:#.*)?$/.test(value) ? value : fallback;
}
