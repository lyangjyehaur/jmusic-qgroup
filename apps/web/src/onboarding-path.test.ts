import { expect, it } from 'vitest';
import { onboardingPath, onboardingReturn } from './onboarding-path';
it('keeps complete local activity routes while rejecting external and recursive redirects', () => {
  const route = '/activities/abc/signup?invite=one#participants';
  expect(onboardingReturn(route)).toBe(route);
  expect(new URLSearchParams(onboardingPath(route).split('?')[1]).get('returnTo')).toBe(route);
  for (const value of ['//outside.example', '/\\outside.example', '/welcome?returnTo=/welcome', '/login', '/auth/confirm', '/register', '/activities\n']) expect(onboardingReturn(value)).toBe('/activities');
});
it('keeps Beta query and hash through onboarding and avoids nested auth or welcome pages', () => {
  const route = '/beta/activities/listen?invite=one#participants';
  const path = onboardingPath(route);
  expect(path.split('?')[0]).toBe('/beta/welcome');
  expect(onboardingPath('/beta')).toBe('/beta/welcome?returnTo=%2Fbeta');
  expect(new URLSearchParams(path.split('?')[1]).get('returnTo')).toBe(route);
  for (const value of ['/beta/welcome?returnTo=/beta/welcome', '/beta/login', '/beta/auth/confirm', '/beta/register']) {
    expect(onboardingReturn(value)).toBe('/beta/activities');
  }
  expect(onboardingPath('//outside.example')).toBe('/welcome?returnTo=%2Factivities');
});
