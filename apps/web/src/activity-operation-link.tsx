import { createContext, useContext } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

export type ActivityOperationReturn = { base: string; path: string; scope: string; musicEpoch: number | null };
export const ActivityOperationReturnContext = createContext<ActivityOperationReturn | null>(null);

/** Router state survives the fresh music-access check without persisting private inputs. */
export function activityOperationReturn(value: unknown, base: string, scope: string | undefined, musicEpoch: number | null) {
  if (!value || typeof value !== 'object') return null;
  const saved = value as Partial<ActivityOperationReturn>;
  return saved.base === base && saved.scope === scope && saved.musicEpoch === musicEpoch
    && typeof saved.path === 'string' && saved.path.split(/[?#]/, 1)[0] === base ? saved.path : null;
}

export function useActivityOperationState(to: LinkProps['to'], state?: LinkProps['state']) {
  const saved = useContext(ActivityOperationReturnContext);
  const path = typeof to === 'string' ? to.split(/[?#]/, 1)[0] : to.pathname;
  return saved && path?.startsWith(saved.base + '/')
    ? { ...state, activityOperationReturn: saved } : state;
}

/** Keep native anchor behavior, including modifier clicks and direct/new-tab entry. */
export function ActivityLink({ to, state, ...props }: LinkProps) {
  const nextState = useActivityOperationState(to, state);
  return <Link {...props} to={to} state={nextState}/>;
}
