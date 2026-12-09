/*
 *  Calendar system used to show and pick dates, by locale.
 *
 *  To move a locale to the Ethiopian calendar, add it to kEthiopianCalendarLocales.
 *  Formatted dates (calculator due date, .format-date elements) follow automatically.
 *  The gestational calculator picker also needs jQuery Calendars localizations for
 *  the locale, loaded by the app (see www-templates/app-libs.html):
 *    $.calendars.calendars.ethiopian.prototype.regionalOptions[locale]  month/day names
 *    $.calendarsPicker.regionalOptions[locale]                          picker strings
 */

const kEthiopianCalendarLocales = ["am"];

function usesEthiopianCalendar(locale) {
  return kEthiopianCalendarLocales.includes(locale);
}

// Long form date, e.g. "December 8, 2026" (en) or "29 ኅዳር 2019" (am),
// in the locale's calendar system.
function formatLongDate(date, locale) {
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
