export function onboardingReturn(value: string | null | undefined): string {
  if (!value || !/^\/(?!\/)/.test(value) || /[\\\u0000-\u0020\u007f]/.test(value)) return '/activities';
  const url = new URL(value, 'https://local.invalid');
  if (url.origin !== 'https://local.invalid' || /^\/(?:beta\/)?(?:welcome|login|auth|register)(?:\/|$)/.test(url.pathname)) {
    return url.pathname.startsWith('/beta/') ? '/beta/activities' : '/activities';
  }
  return value;
}
export const onboardingPath = (returnTo?: string | null) => '/welcome?' + new URLSearchParams({ returnTo: onboardingReturn(returnTo) });
