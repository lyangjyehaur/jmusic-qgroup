import { errorText, uiText } from './language';
import type { OperationTone } from './operation-message';

/** A confirmed write stays successful even when refreshing or local storage fails.
 * Keep the caller's saved request identity so its retry cannot duplicate the write. */
export function operationFailure(error: unknown, accepted: boolean, retryLabel: string): { message: string; tone: OperationTone } {
  const retry = uiText('請按「') + retryLabel + uiText('」重試。');
  if (accepted) {
    const reason = error instanceof Error && error.message === 'storage'
      ? uiText('操作已成功，但本機未能記錄結果。')
      : uiText('操作已成功，但未能更新畫面。');
    return { message: reason + ' ' + retry, tone: 'success' };
  }
  // A valid server error has a concrete reason, including rate limits and 5xx.
  // Do not replace it with an invented pending business state.
  const reason = error instanceof Error ? errorText(error) : uiText('未收到伺服器回覆，無法顯示操作結果。');
  return { message: reason + ' ' + retry, tone: 'error' };
}

export function reportOperationFailure(setMessage: (message: string, tone?: OperationTone) => void, error: unknown, accepted: boolean, retryLabel: string) {
  const failure = operationFailure(error, accepted, retryLabel);
  setMessage(failure.message, failure.tone);
}
