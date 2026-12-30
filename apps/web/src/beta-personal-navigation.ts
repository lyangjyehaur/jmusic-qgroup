export const betaMe = '/beta/me';
export const betaMyMusic = betaMe + '/music';
export const betaMusicFields=betaMyMusic+'/details';
export const betaMusicContact=betaMyMusic+'/contact';
export const betaMusicShare=betaMyMusic+'/share';
export const betaMusicEntries=betaMyMusic+'/entries';
export const betaMyAnime = betaMe + '/anime';
export const betaMyProfile = betaMe + '/profile';
export const betaPaymentCodes = betaMe + '/payment-codes';
export const betaAppearance = betaMe + '/appearance';

/** Personal editing may return only to an existing Beta destination. */
export function betaPersonalReturn(value: unknown, fallback = betaMe) {
  if (typeof value !== 'string' || /[\\\u0000-\u0020]/.test(value)) return fallback;
  const url=new URL(value,'https://local.invalid');
  if(url.pathname+url.search+url.hash!==value)return fallback;
  return /^\/beta\/(?:interests\/(?:music|anime)(?:\/[^/?#]+)?|people(?:\/[^/?#]+)?|inbox|live|admin\/live-rooms|me(?:\/(?:music(?:\/(?:details|contact|share|entries(?:\/(?:new|[^/?#]+\/(?:edit|delete)))?))?|anime|profile|appearance|participation|songs|devices|payment-codes))?|activities(?:\/(?:drafts\/[^/?#]+\/edit|[^/?#]+(?:\/(?:edit|claims|invitations))?))?)(?:\?[^#]*)?(?:#.*)?$/.test(value) ? value : fallback;
}
