import type { QueryClient } from '@tanstack/react-query';
import { announceAccountChange } from './account-session';

export function refreshProfileName(client: QueryClient, scope: string) {
  void client.invalidateQueries({ queryKey: ['session'] });
  void client.invalidateQueries({ queryKey: ['private', scope] });
  void client.invalidateQueries({ queryKey: ['activities'] });
  announceAccountChange();
}
