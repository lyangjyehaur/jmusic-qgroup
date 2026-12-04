import { type ReactNode } from 'react';
import { CircleAlert, Info, LoaderCircle, TriangleAlert } from 'lucide-react';

type NoticeProps = { children: ReactNode; actions?: ReactNode; className?: string };
type OptionalAnnouncement = NoticeProps & { announce?: boolean };
type Tone = 'info' | 'empty' | 'warning' | 'error' | 'loading';

function NoticeFrame({ children, actions, className = '', tone, role }: NoticeProps & { tone: Tone; role?: 'status' | 'alert' }) {
  const Icon = tone === 'loading' ? LoaderCircle : tone === 'warning' ? TriangleAlert : tone === 'error' ? CircleAlert : tone === 'info' ? Info : null;
  return <div className={'notice notice-' + tone + (className ? ' ' + className : '')}>
    {Icon && <Icon className="notice-icon" size={20} aria-hidden="true" focusable="false"/>}
    <div className="notice-content">
      <div className="notice-message" role={role} aria-live={role === 'alert' ? 'assertive' : role === 'status' ? 'polite' : undefined} aria-atomic={role ? true : undefined}>{children}</div>
      {actions && <div className="notice-actions">{actions}</div>}
    </div>
  </div>;
}

/** Persistent guidance stays in reading order; announce only a changed result. */
export function InfoNotice({ announce = false, ...props }: OptionalAnnouncement) {
  return <NoticeFrame {...props} tone="info" role={announce ? 'status' : undefined}/>;
}
export function EmptyNotice(props: NoticeProps) {
  return <NoticeFrame {...props} tone="empty"/>;
}
/** Restrictions and risks are not urgent errors. Announce newly blocked work politely. */
export function WarningNotice({ announce = false, ...props }: OptionalAnnouncement) {
  return <NoticeFrame {...props} tone="warning" role={announce ? 'status' : undefined}/>;
}
export function ErrorNotice(props: NoticeProps) {
  return <NoticeFrame {...props} tone="error" role="alert"/>;
}
export function LoadingNotice(props: NoticeProps) {
  // A busy live region can defer its own announcement until it is removed.
  // Content regions own aria-busy; this status remains available immediately.
  return <NoticeFrame {...props} tone="loading" role="status"/>;
}
