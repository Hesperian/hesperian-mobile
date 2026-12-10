/*
 *  Calendar system used to show and pick dates, by locale.
 *
 *  To move a locale to the Ethiopian calendar, add it to kEthiopianCalendarLocales.
 *  Formatted dates (calculator due date, .format-date elements) follow automatically.
 *  The gestational calculator picker also needs the locale's Ethiopian month and
 *  weekday names, either from jQuery Calendars localization files loaded by the
 *  app (see www-templates/app-libs.html, as for am):
 *    $.calendars.calendars.ethiopian.prototype.regionalOptions[locale]  month/day names
 *    $.calendarsPicker.regionalOptions[locale]                          picker strings
 *  or from the locale's resources (as for ti): common.calculator.ethiopianMonthNames,
 *  dayNames, dayNamesShort, previousMonth, nextMonth.
 */

import { resources } from "../resources";

const kEthiopianCalendarLocales = ["am", "ti"];

// Long date order (from CLDR) for dates formatted from the app's own month
// names: locales whose Intl data is missing in some engines (notably Android's
// Chromium WebView, which falls back to English for ha, ig, lg, om, rw, ti and
// yo), and Ethiopian dates for locales with ethiopianMonthNames resources.
// Anything not listed uses kDefaultDatePattern.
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

// Ethiopian calendar date for a JS Date: { year, month (1-13), day }
function toEthiopian(date) {
  // Julian Day Number of the date; 1723856 is the JDN of Meskerem 1, year 1
  const jdn =
    Math.floor(
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
    ) + 2440588;
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year:
      4 * Math.floor((jdn - 1723856) / 1461) +
      Math.floor(r / 365) -
      Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

function formatWithPattern(locale, day, monthName, year) {
  const pattern = kFallbackDatePatterns[locale] || kDefaultDatePattern;
  return pattern
    .replace("{day}", day)
    .replace("{month}", monthName)
    .replace("{year}", year);
}

// Long date from the app's own month names, or null if the app has none.
// Ethiopian locales use ethiopianMonthNames; others use (Gregorian) monthNames.
function formatWithResources(date, locale) {
  if (usesEthiopianCalendar(locale)) {
    const monthNames = resources.get(
      "common.calculator.ethiopianMonthNames",
      locale
    );
    if (!monthNames) {
      return null;
    }
    const { year, month, day } = toEthiopian(date);
    return formatWithPattern(locale, day, monthNames[month - 1], year);
  }

  const monthNames = resources.get("common.calculator.monthNames", locale);
  if (!monthNames) {
    return null;
  }
  return formatWithPattern(
    locale,
    date.getDate(),
    monthNames[date.getMonth()],
    date.getFullYear()
  );
}

// Long form date, e.g. "December 8, 2026" (en) or "29 ኅዳር 2019" (am),
// in the locale's calendar system.
function formatLongDate(date, locale) {
  // Ethiopian month names from resources always win, so dates match the
  // calendar picker (which uses the same names) on every platform.
  // Otherwise use the resources only when Intl lacks the locale.
  if (
    (usesEthiopianCalendar(locale) &&
      resources.get("common.calculator.ethiopianMonthNames", locale)) ||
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
