import { useContext, type ReactNode } from 'react';
import { Heading, Text } from 'yahha-ui';
import { useActivityAction } from './activity-action-context';
import { DialogPageContext, EmbeddedPageContext } from './page-context';

export type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  inlineActions?: boolean;
  back?: ReactNode;
  meta?: ReactNode;
};

export function PageHeader({ title, description, actions, inlineActions = false, back, meta }: PageHeaderProps) {
  const embedded = useContext(EmbeddedPageContext), dialog = useContext(DialogPageContext), action = useActivityAction();
  const context = action ? 'operation' : dialog ? 'dialog' : embedded ? 'embedded' : 'page';
  const showTitle = !action && !dialog;
  if (!showTitle && !description && !actions && !back && !meta) return null;
  return <header className="page-header app-page-header" data-context={context} style={inlineActions ? { gridTemplateColumns: 'minmax(0, 1fr) fit-content(75%)', alignItems: 'center' } : undefined}>
    {back && <div className="page-header-back">{back}</div>}
    {(showTitle || description) && <div className="page-heading"><div className="page-heading-content">
      {showTitle && <Heading className="page-header-title" level={embedded ? 2 : 1}>{title}</Heading>}
      {description && <Text className="page-header-description" tone="muted">{description}</Text>}
    </div></div>}
    {actions && <div className="page-actions page-header-actions" style={inlineActions ? { width: 'auto', justifyContent: 'flex-end' } : undefined}>{actions}</div>}
    {meta && <div className="page-header-meta">{meta}</div>}
  </header>;
}
