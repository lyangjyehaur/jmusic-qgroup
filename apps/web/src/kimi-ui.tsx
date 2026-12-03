import { useOperationMessage } from './operation-message';
import {
  Children, isValidElement,
  type ButtonHTMLAttributes, type CSSProperties, type ReactElement, type ReactNode,
  type ComponentProps,
} from 'react';
import { AlertCircle, Check } from 'lucide-react';
import {
  Avatar as YAvatar,
  Badge as YBadge,
  Button as YButton,
  Dialog as YDialog,
  EmptyState as YEmptyState,
  Heading as YHeading,
  IconButton as YIconButton,
  Input as YInput,
  Checkbox as YCheckbox,
  Switch as YSwitch,
  RadioGroup as YRadioGroup,
  Accordion as YAccordion,
  Popover as YPopover,
  Select as YSelect,
  Tabs as YTabs,
  Text as YText,
  Textarea as YTextarea,
  CloseIcon,
  CopyIcon,
  SearchIcon,
  type SelectOption,
  type ButtonProps as YahhaButtonProps,
} from 'yahha-ui';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { uiText, displayLocale } from './language';
type User = { name: string; avatar: string; color: string; avatarUrl?:string };


export const cn = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/**
 * 共用元件轉接層：對外保留原型既有的 props，對內改用 Yahha UI 對應元件。
 * 元件庫內建簡體文案（「請選擇」「关闭弹窗」「关闭提示」）在此統一改為繁體或隱藏。
 */

export function Button({ variant = 'primary', size = 'md', loading, children, className, disabled, ...props }: Omit<YahhaButtonProps, 'variant'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'text';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const yahhaVariant = variant === 'danger' ? 'primary' : variant === 'text' ? 'ghost' : variant;
  return <YButton
    variant={yahhaVariant}
    appearance={variant === 'primary' || variant === 'danger' ? 'soft' : 'default'}
    destructive={variant === 'danger'}
    size={size}
    loading={loading}
    disabled={disabled || loading}
    className={cn('button', `button-${variant}`, `button-${size}`, className)}
    {...props}
  >{children}</YButton>;
}

export function IconButton({ label, children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return <YIconButton
    aria-label={label}
    title={label}
    variant="ghost"
    size="sm"
    className={cn('icon-button', className)}
    {...props}
  >{children}</YIconButton>;
}

export function Badge({ children, tone = 'neutral', dot = false }: {
  children: ReactNode;
  tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'outline';
  dot?: boolean;
}) {
  const yahhaTone = tone === 'green' ? 'success' : ['amber', 'red', 'blue'].includes(tone) ? 'accent' : 'neutral';
  return <YBadge
    tone={yahhaTone}
    appearance={tone === 'outline' ? 'stamp' : 'default'}
    className={cn('badge', `badge-${tone}`)}
  >{dot && <span className="badge-dot" />}{children}</YBadge>;
}

export function Avatar({ user, size = 'md' }: {
  user: User;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const yahhaSize: 'sm' | 'md' | 'lg' = size === 'xl' ? 'lg' : size;
  return <YAvatar
    name={user.name}
    src={user.avatarUrl||undefined}
    size={yahhaSize}
    fallback={user.avatar}
    className={cn('avatar', `avatar-${size}`)}
    style={{ '--avatar-color': user.color } as CSSProperties}
  />;
}

/**
 * 只保留可安全對應到 YSelect（以 button 為觸發器）的原生屬性。
 * 不沿用 SelectHTMLAttributes 的事件處理器，避免 HTMLSelectElement 與 HTMLButtonElement 型別衝突。
 */
type OwnSelectProps = {
  children?: ReactNode;
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[] | null;
  onChange?: (event: { target: { value: string } }) => void;
  label?: ReactNode;
  hint?: string;
  error?: string;
  className?: string;
  id?: string;
  name?: string;
  title?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  form?: string;
  autoComplete?: string;
  required?: boolean;
  disabled?: boolean;
};

/**
 * 固定選項的單選：由 <option> 轉成 SelectOption，透過 onValueChange 轉回既有 onChange。
 * 單獨使用（篩選列）時標籤以 sr-only 隱藏；包在 Field 內則顯示欄位標籤。
 */
export function Select({
  children, value, defaultValue, onChange, label, hint, error, className,
  required, disabled, name, id, title, form, autoComplete, 'aria-label': ariaLabel, 'aria-describedby': describedBy,
}: OwnSelectProps) {
  const options: SelectOption[] = Children.toArray(children)
    .filter(isValidElement)
    .map((option) => {
      const p = option.props as { value?: unknown; children?: ReactNode; disabled?: boolean };
      const text = p.children;
      const fallbackValue = typeof text === 'string' || typeof text === 'number' ? String(text) : '';
      return {
        value: p.value !== undefined ? String(p.value) : fallbackValue,
        label: <span data-option-value={p.value !== undefined ? String(p.value) : fallbackValue}>{text ?? fallbackValue}</span>,
        disabled: p.disabled,
        textValue: nodeText(text),
      };
    });
  const hiddenLabel = !label;
  return <YSelect
    label={label ?? ariaLabel ?? '選項'}
    options={options}
    value={value === undefined ? undefined : value === null ? null : String(value)}
    defaultValue={defaultValue == null ? options.find(option => !option.disabled)?.value : String(defaultValue)}
    // Option reconciliation/autofill can report the controlled value again. Like a
    // native select, notify the form only when its value actually changes.
    onValueChange={(next) => {
      if (next !== null && (value === undefined || next !== String(value ?? ''))) {
        onChange?.({ target: { value: next } });
      }
    }}
    placeholder={options.find(option => option.value === '')?.label ?? '請選擇'}
    hint={hint}
    error={error}
    required={required}
    disabled={disabled}
    name={name}
    id={id}
    title={title}
    aria-label={ariaLabel}
    {...(ariaLabel ? { 'aria-labelledby': '' } : {})}
    aria-describedby={describedBy}
    form={form}
    autoComplete={autoComplete}
    className={cn('select-wrap', className, hiddenLabel && 'select-no-label')}
    classNames={{
      label: hiddenLabel ? 'sr-only' : 'yj-label',
      trigger: 'yj-trigger',
      value: 'yj-value',
      option: 'yj-option',
      popup: 'yj-select-popup',
    }}
  />;
}

function nodeText(node: ReactNode): string {
  return Children.toArray(node).map(child => isValidElement<{children?: ReactNode}>(child)
    ? nodeText(child.props.children) : typeof child === 'string' || typeof child === 'number' ? String(child) : '').join('');
}

export function Checkbox({ className, ...props }: ComponentProps<typeof YCheckbox>) {
  return <YCheckbox {...props} className={cn('yj-checkbox', className)} />;
}

export function Switch({ className, ...props }: ComponentProps<typeof YSwitch>) {
  return <YSwitch {...props} className={cn('yj-switch', className)} />;
}

export function RadioGroup<T extends string>({ className, ...props }: ComponentProps<typeof YRadioGroup<T>>) {
  return <YRadioGroup {...props} className={cn('yj-radio-group', className)} />;
}

/** Keep closed forms mounted, and allow an externally changed open flag to reveal them. */
export function Disclosure({ title, children, open, onOpenChange, className, headingLevel = 3, ...props }: {
  title: ReactNode; children?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void;
  headingLevel?: ComponentProps<typeof YAccordion>['headingLevel'];
} & Omit<ComponentProps<'div'>, 'title' | 'onToggle' | 'defaultValue'>) {
  const [expanded, setExpanded] = useState(!!open);
  const previousOpen = useRef(open);
  useEffect(() => {
    if (previousOpen.current !== open) { previousOpen.current = open; setExpanded(!!open); }
  }, [open]);
  const isOpen = onOpenChange ? !!open : expanded;
  return <YAccordion {...props} headingLevel={headingLevel} keepMounted value={isOpen ? ['content'] : []}
    onValueChange={next => { const value = next.includes('content'); setExpanded(value); onOpenChange?.(value); }}
    className={cn('disclosure', className)} data-open={isOpen || undefined}
    classNames={{ trigger: 'disclosure-trigger', panel: 'disclosure-panel', heading: 'disclosure-heading', item: 'disclosure-item' }}
    items={[{ value: 'content', title, content: children }]} />;
}

/** Anchored menus dismiss on Escape, outside click and navigation. */
export function PopupMenu({ title, label, heading, children, className }: { title: ReactNode; label?: string; heading?: ReactNode; children: ReactNode; className?: string }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [location.key]);
  return <div className={cn('popup-menu', className)}><YPopover open={open} onOpenChange={setOpen}
    title={heading ?? label ?? nodeText(title)} closeLabel="關閉選單" align="end"
    trigger={<Button variant="ghost" className="menu-trigger" aria-label={label}>{title}</Button>}
    className="kimi menu-popover">{children}</YPopover></div>;
}

/** 欄位容器：單一原生 input / textarea / Select 直接交給對應的 Yahha 欄位元件。 */
export function Field({ label, hint, error, required, children, className }: {
  label: ReactNode; hint?: string; error?: string; required?: boolean; children: ReactNode; className?: string;
}) {
  const child = isValidElement(children) ? (children as ReactElement<any>) : null;
  const shared = { label, hint, error, required };
  if (child && child.type === 'input') {
    return <YInput {...shared} {...child.props} className={cn('yj-field', className)} />;
  }
  if (child && child.type === 'textarea') {
    return <YTextarea {...shared} {...child.props} className={cn('yj-field', className)} />;
  }
  if (child && (child.type === 'select' || child.type === Select)) {
    return <Select
      {...(child.props as OwnSelectProps)}
      {...shared}
      className={cn(child.props.className as string | undefined, className)}
    />;
  }
  return <div className={cn('field', className)}>
    <span className="field-label">{label}{required && <span className="required">必填</span>}</span>
    {children}
    {(error || hint) && <span className={cn('field-hint', error && 'field-error')}>{error && <AlertCircle size={13} />}{error || hint}</span>}
  </div>;
}

/** Content stays inside the selected panel. Hidden panels retain their ARIA
 * targets without mounting other views or starting their requests. */
export function Tabs({ items, value, onChange, children, listClassName, label = uiText('切換內容') }: {
  items: { value: string; label: string; count?: number }[];
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  listClassName?: string;
  label?: string;
}) {
  return <YTabs
    label={label}
    value={value}
    onValueChange={(next) => { if (next) onChange(next); }}
    appearance="default"
    keepMounted
    items={items.map((item) => ({
      value: item.value,
      label: <>{item.label}{item.count !== undefined && <span className="tab-count">{item.count}</span>}</>,
      content: item.value === value ? children : null,
    }))}
    className="tabs"
    classNames={{ list: cn('yj-tabs-list', listClassName), tab: 'tab', panel: 'yj-tabs-panel' }}
  />;
}

/** URL destinations are links, so browser history and opening another tab
 * work without pretending that an external page is an empty tab panel. */
export function TabNavigation({ items, value, onChange, label }: {
  items: { value: string; label: string; to: string; count?: number }[];
  value: string;
  onChange?: (value: string) => void;
  label: string;
}) {
  return <nav className="tabs tab-navigation" aria-label={label}><div className="yj-tabs-list">
    {items.map(item => <Link key={item.value} className="tab" to={item.to}
      aria-current={item.value === value ? 'page' : undefined} data-active={item.value === value ? '' : undefined}
      onClick={event => {
        if (!onChange || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); onChange(item.value);
      }}>
      {item.label}{item.count !== undefined && <span className="tab-count">{item.count}</span>}
    </Link>)}
  </div></nav>;
}

export function PageHeader({ title, description, actions, back }: {
  title: string; description?: string; actions?: ReactNode; back?: ReactNode;
}) {
  return <header className="page-header">
    <div className="page-heading">{back}<div className="page-heading-content"><YHeading level={1}>{title}</YHeading>{description && <YText size="sm" tone="muted">{description}</YText>}</div></div>
    {actions && <div className="page-actions">{actions}</div>}
  </header>;
}

/** 受控對話框；手機全螢幕、返回原活動與安全區由 styles.css 處理。 */
export function Modal({ title, description, children, onClose, footer, wide = false, closeLabel = uiText('關閉對話框') }: {
  title: string; description?: string; children: ReactNode; onClose: () => void; footer?: ReactNode; wide?: boolean; closeLabel?: string;
}) {
  return <YDialog
    open
    onOpenChange={(open) => { if (!open) onClose(); }}
    title={title}
    description={description}
    footer={footer}
    closeLabel={closeLabel}
    className={cn('kimi', 'yj-dialog', wide && 'yj-dialog-wide')}
    disablePointerDismissal
  >{children}</YDialog>;
}

export function EmptyState({ title, description, action }: {
  title: string; description: string; action?: ReactNode;
}) {
  return <YEmptyState title={title} description={description} action={action} motif="paper" className="empty-state" />;
}

export function SearchInput({ value, onChange, placeholder, autoFocus, label, disabled }: {
  value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean; label?: string; disabled?: boolean;
}) {
  return <YInput
    label={label ?? placeholder}
    type="search"
    disabled={disabled}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing && value) { event.preventDefault(); onChange(''); } }}
    placeholder={placeholder}
    autoFocus={autoFocus}
    leading={<SearchIcon size="sm" />}
    trailing={value ? <YIconButton
      disabled={disabled}
      aria-label="清除搜尋"
      variant="ghost"
      size="sm"
      className="icon-button"
      onClick={event => {
        // Keep keyboard/mobile input active when the trailing control disappears.
        event.currentTarget.closest('.search-input')?.querySelector<HTMLInputElement>('input')?.focus();
        onChange('');
      }}
    ><CloseIcon size="sm" /></YIconButton> : undefined}
    className="search-input"
    classNames={{
      label: 'sr-only',
      input: 'yj-search-input',
      inputWrapper: 'yj-search-wrap',
      leading: 'yj-search-leading',
      trailing: 'yj-search-trailing',
    }}
  />;
}

export function CopyButton({ value, label = uiText('複製') }: { value: string; label?: string }) {
  const [, setMessage] = useOperationMessage();
  return <><YIconButton aria-label={label} variant="ghost" size="sm" className="icon-button" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setMessage(uiText('已複製。'), 'success'); }
    catch { setMessage(uiText('無法自動複製，請手動複製：') + value, 'error'); }
  }}><CopyIcon size="sm" /></YIconButton></>;
}

export function CheckLine({ checked, children }: { checked: boolean; children: ReactNode }) {
  return <span className={cn('check-line', checked && 'checked')}>{checked && <Check size={13} />}{children}</span>;
}

export function formatDateTime(value: string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat(displayLocale(), { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

export function statusTone(status: string): 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'outline' {
  if (['報名中', '正式', '出席', '已結清', '可以'].includes(status)) return 'green';
  if (['候補', '待確認', '待核對', '可能', '逾期退出申請', '遲到', '早退'].includes(status)) return 'amber';
  if (['已取消', '缺席', '已退出', '失敗'].includes(status)) return 'red';
  if (['進行中'].includes(status)) return 'blue';
  return 'neutral';
}
