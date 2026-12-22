import {expect,it} from 'vitest';
import {betaDiscoveryReturn} from './beta-discovery-navigation';
import {betaPersonalReturn} from './beta-personal-navigation';
it('allows module returns and rejects URL normalization and external paths',()=>{
 for(const value of ['/beta/interests/music?q=a&take=48','/beta/interests/anime/a_123','/beta/people/member#p']){
  expect(betaDiscoveryReturn(value,'/beta/people')).toBe(value);expect(betaPersonalReturn(value)).toBe(value);
 }
 for(const value of ['//outside.test','/beta/people/../login','/beta/interests/music/%2e%2e','/beta/people/evil\\path'])expect(betaDiscoveryReturn(value,'/beta/people')).toBe('/beta/people');
});
