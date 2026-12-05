import { displayLocale } from './language';

// A list reuses a handful of locale/timezone formats. Bound retained formatters
// so user supplied historical zones cannot grow this cache without limit.
const formats = new Map<string, Intl.DateTimeFormat>();
export function dateFormat(options: Intl.DateTimeFormatOptions) {
  const locale = displayLocale(), key = JSON.stringify([locale, options]);
  let format = formats.get(key);
  if (format) { formats.delete(key); formats.set(key, format); return format; }
  format = new Intl.DateTimeFormat(locale, options);
  formats.set(key, format);
  if (formats.size > 48) formats.delete(formats.keys().next().value!);
  return format;
}
