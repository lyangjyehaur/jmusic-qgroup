import { expect, it } from 'vitest';
import { onboardingPath, onboardingReturn } from './onboarding-path';
it('keeps complete local activity routes while rejecting external and recursive redirects', () => {
  const route = '/activities/abc/signup?invite=one#participants';
  expect(onboardingReturn(route)).toBe(route);
  expect(new URLSearchParams(onboardingPath(route).split('?')[1]).get('returnTo')).toBe(route);
  for (const value of ['//outside.example', '/\\outside.example', '/welcome?returnTo=/welcome', '/login', '/auth/confirm', '/register', '/activities\n']) expect(onboardingReturn(value)).toBe('/activities');
});
