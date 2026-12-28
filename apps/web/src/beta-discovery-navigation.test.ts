import {expect,it} from 'vitest';
import {betaDiscoveryReturn} from './beta-discovery-navigation';
import {betaPersonalReturn} from './beta-personal-navigation';
it('allows module returns and rejects URL normalization and external paths',()=>{
 for(const value of ['/beta/interests/music?q=a&take=48','/beta/interests/anime/a_123','/beta/people/member#p','/beta/me/music/contact?q=qq#top','/beta/me/music/details','/beta/me/music/share?sort=rare','/beta/me/anime?q=%E5%88%A5%E5%90%8D&status=watching&sort=recent&take=48']){
  expect(betaDiscoveryReturn(value,'/beta/people')).toBe(value);expect(betaPersonalReturn(value)).toBe(value);
 }
 for(const value of ['//outside.test','/beta/people/../login','/beta/interests/music/%2e%2e','/beta/people/evil\\path','/beta/me/anime/%2e%2e','/beta/me/anime/../music'])expect(betaDiscoveryReturn(value,'/beta/people')).toBe('/beta/people');
});
