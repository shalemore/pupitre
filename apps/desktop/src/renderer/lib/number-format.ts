import { intlLocale } from "@pupitre/i18n";
import { currentLocale } from "@pupitre/i18n/solid";

// One formatter per locale and options, since building one per call is the slow part of formatting.
const formatters = new Map<string, Intl.NumberFormat>();

/** The formatter for the active locale and these options, built once and kept for the next call. */
function numberFormatter(
  locale: string,
  options: Intl.NumberFormatOptions | undefined,
): Intl.NumberFormat {
  // The options objects are built inline below, so their JSON keeps a stable key for equal options.
  const key = `${locale}\u0000${options === undefined ? "" : JSON.stringify(options)}`;
  const cached = formatters.get(key);
  if (cached !== undefined) return cached;
  const created = new Intl.NumberFormat(locale, options);
  formatters.set(key, created);
  return created;
}

function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return numberFormatter(intlLocale(currentLocale()), options).format(value);
}

export function formatDecimal(value: number, digits: number): string {
  return formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatPercent(value: number): string {
  return formatNumber(value, { style: "percent" });
}
