import { betaFinanceDestination, betaFinanceTodo } from './beta-finance-navigation';
import { betaRosterDestination, betaRosterTodo } from './beta-roster-navigation';
import { describeTodo, type InboxTodo } from './inbox-todo';

function isBetaDestination(to: string) {
  const path = to.split(/[?#]/)[0]!.replace(/^\/g\/g_[a-f0-9]{32}(?=\/)/, '');
  return path === '/beta' || path.startsWith('/beta/');
}

/** Home and inbox share the same reviewed destinations and legacy labels. */
export function describeBetaTodo(todo: InboxTodo) {
  const description = describeTodo(todo);
  const to = betaRosterTodo(todo) ?? betaFinanceTodo(todo) ?? description.to;
  return { ...description, to, legacy: !isBetaDestination(to) };
}

/** Recovery-only records keep their original reader and request identity. */
export function betaOperationDestination(row: { to: string; recoveryOnly?: boolean }) {
  return row.recoveryOnly ? row.to : betaRosterDestination(betaFinanceDestination(row.to));
}
