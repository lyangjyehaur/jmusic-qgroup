import { useContext, type ComponentProps } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button as LegacyButton } from './kimi-ui';
import { BetaSurface } from './beta-dialog';
import { BetaButton } from './beta-ui';

// Shared notices and drafts need the current surface's button without loading form styles.
export function Button({variant='primary',size,loading,disabled,children,startIcon,...props}:ComponentProps<typeof LegacyButton>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacyButton {...props} variant={variant} size={size} loading={loading} disabled={disabled} startIcon={startIcon}>{children}</LegacyButton>;
  return <BetaButton {...props} variant={variant==='ghost'||variant==='text'?'quiet':variant==='secondary'?'secondary':'primary'}
    disabled={disabled||loading} aria-busy={loading||undefined}>
    {loading?<LoaderCircle className="icon" aria-hidden="true"/>:startIcon}{children}
  </BetaButton>;
}
