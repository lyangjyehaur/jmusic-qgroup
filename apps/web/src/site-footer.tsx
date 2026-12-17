import type { ReactNode } from 'react';
import { useHref, useLinkClickHandler } from './router';
import { Link } from 'yahha-ui';
import { QQ_GROUP_URL } from './site-links';

function FooterPageLink({ to, children }: { to: string; children: ReactNode }) {
  const href = useHref(to);
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to);
  return <Link href={href} onClick={onClick}>{children}</Link>;
}

export function SiteFooter() {
  return <footer className="kimi site-footer" role="contentinfo">
    <nav aria-label="網站資訊"><FooterPageLink to="/guide">使用說明</FooterPageLink><FooterPageLink to="/privacy">隱私政策</FooterPageLink><FooterPageLink to="/contact">聯絡營運者</FooterPageLink></nav>
    <nav aria-label="營運者與 QQ 群"><Link href="https://danndann.cn" external translate="no">飯糰</Link><Link href={QQ_GROUP_URL} external translate="no">霧都日音約K</Link></nav>
    <div className="site-footer-filing"><Link href="https://beian.miit.gov.cn/" external translate="no">渝ICP备16002872号-1</Link></div>
  </footer>;
}
