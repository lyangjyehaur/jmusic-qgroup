import type { Plugin } from 'postcss';

/** Named content and shell boundaries. Media queries cannot read CSS variables. */
export const frontendBreakpoints: Record<string, string> = {
  'beta-compact': '(max-width: 450px)', 'beta-song-phone': '(max-width: 410px)',
  'beta-header-tablet': '(min-width: 731px) and (max-width: 890px)',
  'phone-narrow': '(max-width: 360px)', phone: '(max-width: 390px)',
  'beta-narrow': '(max-width: 368px)', 'beta-mobile': '(max-width: 730px)',
  'access-phone': '(max-width: 480px)', 'panel-phone': '(max-width: 480px)',
  'phone-wide': '(max-width: 430px)', 'form-phone': '(max-width: 520px)',
  'dialog-phone': '(max-width: 560px)', 'content-narrow': '(max-width: 640px)',
  mobile: '(max-width: 768px)', split: '(max-width: 860px)',
  'profile-settings': '(max-width: 1000px)', 'form-wide': '(min-width: 1040px)',
  tablet: '(max-width: 1100px)', 'tablet-only': '(min-width: 769px) and (max-width: 1100px)',
  'beta-smallest': '(max-width: 350px)',
  'beta-home-narrow': '(max-width: 365px)',
  'beta-connections-narrow': '(max-width: 370px)',
  'beta-playlist-phone': '(max-width: 500px)',
  'beta-song-layout-phone': '(max-width: 550px)',
  'beta-plan-phone': '(max-width: 580px)',
  'beta-connections-mobile': '(max-width: 760px)',
  'beta-home-mobile': '(max-width: 779px)',
  'beta-plan-wide': '(min-width: 761px)',
  'beta-home-wide': '(min-width: 780px)',
  'beta-connections-wide': '(min-width: 850px)',
  'people-wide': '(min-width: 1400px)',
};
export function breakpointCSS(): Plugin {
  return { postcssPlugin: 'qgroup-frontend-breakpoints', AtRule: { media(rule) {
    rule.params = rule.params.replace(/\(--app-([\w-]+)\)/g, (_, name: string) => {
      const query = frontendBreakpoints[name];
      if (!query) throw rule.error('Unknown frontend breakpoint: ' + name);
      return query;
    });
  } } };
}
