/*
 *  Calendar system used to show and pick dates, by locale.
 *
 *  To move a locale to the Ethiopian calendar, add it to kEthiopianCalendarLocales.
 *  Formatted dates (calculator due date, .format-date elements) follow automatically.
 *  The gestational calculator picker also needs jQuery Calendars localizations for
 *  the locale, loaded by the app (see www-templates/app-libs.html):
 *    $.calendars.calendars.ethiopian.prototype.regionalOptions[locale]  month/day names
 *    $.calendarsPicker.regionalOptions[locale]                          picker strings
 *  formatLongDate's fallback (below) only covers the Gregorian calendar, so the
 *  locale also needs Intl support for its Ethiopian dates on Android.
 */

import { resources } from "../resources";

const kEthiopianCalendarLocales = ["am"];

// Long date order (from CLDR) for locales whose Intl data is missing in some
// engines, notably Android's Chromium WebView, which falls back to English for
// ha, ig, lg, om, rw, ti and yo. Anything not listed uses kDefaultDatePattern.
const kDefaultDatePattern = "{day} {month} {year}";
const kFallbackDatePatterns = {
  ha: "{day} {month}, {year}",
  om: "{month} {day}, {year}",
  rw: "{year} {month} {day}",
  ti: "{month} {day}, {year}",
};

function usesEthiopianCalendar(locale) {
  return kEthiopianCalendarLocales.includes(locale);
}

// Gregorian long date from the app's own month names, for when Intl lacks the locale.
// Returns null if the app has no month names for it.
function formatWithResources(date, locale) {
  const monthNames = resources.get("common.calculator.monthNames", locale);
  if (!monthNames) {
    return null;
  }
  const pattern = kFallbackDatePatterns[locale] || kDefaultDatePattern;
  return pattern
    .replace("{day}", date.getDate())
    .replace("{month}", monthNames[date.getMonth()])
    .replace("{year}", date.getFullYear());
}

// Long form date, e.g. "December 8, 2026" (en) or "29 ኅዳር 2019" (am),
// in the locale's calendar system.
function formatLongDate(date, locale) {
  if (
    !usesEthiopianCalendar(locale) &&
    Intl.DateTimeFormat.supportedLocalesOf([locale]).length === 0
  ) {
    const formatted = formatWithResources(date, locale);
    if (formatted) {
      return formatted;
    }
  }

  const tag = usesEthiopianCalendar(locale) ? `${locale}-u-ca-ethiopic` : locale;
  const formatter = new Intl.DateTimeFormat(tag, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // ICU appends an era for some Ethiopic locales ("AM", or "ERA1" when it has
  // no localized name), so drop it.
  return formatter
    .formatToParts(date)
    .filter((part) => part.type !== "era")
    .map((part) => part.value)
    .join("")
    .trim();
}

export { usesEthiopianCalendar, formatLongDate };
