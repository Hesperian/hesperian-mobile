/*
 *  Calendar system adapters for the gestational calculator date selector.
 *
 *  An adapter does month/day arithmetic in one calendar system, with
 *  1-based months:
 *    months(today, count)        -> [{ year, month, name, shortname }], newest first
 *    daysInMonth(year, month)    -> number
 *    toMoment(year, month, day)  -> moment (Gregorian) for that day
 *    fromDate(date)              -> { year, month, day } for a JS Date
 */

import moment from "moment";

// resources: calculator resources with monthNames / monthNamesShort
function gregorianAdapter(resources) {
  return {
    months(today, count) {
      const months = [];
      const month = moment(today);
      for (let i = 0; i < count; i++) {
        const monthIndex = month.month();
        months.push({
          year: month.year(),
          month: monthIndex + 1,
          name: resources.monthNames[monthIndex],
          shortname: resources.monthNamesShort[monthIndex],
        });
        month.subtract(1, "month");
      }
      return months;
    },
    daysInMonth(year, month) {
      return moment([year, month - 1]).daysInMonth();
    },
    toMoment(year, month, day) {
      return moment([year, month - 1, day]);
    },
    fromDate(date) {
      return {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
      };
    },
  };
}

// jqCalendar: a jQuery Calendars instance, e.g. $.calendars.instance("ethiopian", "am")
function jqCalendarAdapter(jqCalendar) {
  const local = jqCalendar.local;
  return {
    months(today, count) {
      const months = [];
      const date = jqCalendar.fromJSDate(moment(today).toDate());
      let year = date.year();
      let month = date.month();
      for (let i = 0; i < count; i++) {
        months.push({
          year: year,
          month: month,
          name: local.monthNames[month - 1],
          shortname: local.monthNamesShort[month - 1],
        });
        month--;
        if (month < 1) {
          year--;
          month = jqCalendar.monthsInYear(year);
        }
      }
      return months;
    },
    daysInMonth(year, month) {
      return jqCalendar.daysInMonth(year, month);
    },
    toMoment(year, month, day) {
      return moment(jqCalendar.newDate(year, month, day).toJSDate());
    },
    fromDate(date) {
      const cdate = jqCalendar.fromJSDate(date);
      return { year: cdate.year(), month: cdate.month(), day: cdate.day() };
    },
  };
}

export { gregorianAdapter, jqCalendarAdapter };
