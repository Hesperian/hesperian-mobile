/*
 *  search
 *
 * Handles searchbar search ui.
 */

/// Gestational calculator.
/*
 *  Main functionality is a date picker. Once you have the date
 *  you report various options.
 */

import { Dom7 } from "framework7/bundle";
import Template7 from "template7";
import MessageFormat from "messageformat";
import "./calendar.scss";
import { daysToToday } from "./date-utils";
import { getApp } from "../app";
import { createSmartSelectAccessibilityHandlers } from "../accessibility/smart-select-a11y";

let $$ = Dom7;

const dateSelectorContent = Template7.compile(`
<div class="calendar-date-select-container" role="group" aria-labelledby="date-selector-legend">
  <div id="date-selector-legend" class="date-selector-legend visually-hidden">{{@root.dateSelectionLabel}}</div>
  <div class="calendar-date-select">
    <div class="select-month-container calendar-button">
      <a class="item-link smart-select select-month" href="#" role="button" aria-haspopup="dialog" aria-expanded="false" aria-label="{{@root.monthTitle}}">
        <select name="months" aria-label="{{@root.monthTitle}}">
        {{#each month}}
          <option value="{{value}}" data-display-as="{{shortname}}">{{name}} {{year}}</option>
        {{/each}}
        </select>
        <div class="item-content">
          <div class="item-inner">
            <div class="item-title" aria-hidden="true">{{@root.monthTitle}}</div>
            <div class="item-after"></div>
          </div>
        </div>
      </a>
    </div>
    <div class="select-day-container calendar-button">
    <a class="item-link smart-select select-day" href="#" role="button" aria-haspopup="dialog" aria-expanded="false" aria-label="{{@root.dayTitle}}">
      <select name="days" aria-label="{{@root.dayTitle}}">
        <option value="" disabled selected></option>
        {{#each day}}
          <option value="{{value}}">{{name}}</option>
        {{/each}}
      </select>
      <div class="item-content">
        <div class="item-inner">
          <div class="item-title" aria-hidden="true">{{@root.dayTitle}}</div>
          <div class="item-after"></div>
        </div>
      </div>
    </a>
  </div>
  <div class="date-choice-go-container calendar-button">
    <a class="item-link date-choice-go" href="#" role="button" aria-label="{{@root.goTitle}}" aria-disabled="true" tabindex="-1">
     <div class="item-content">
       <div class="item-inner">
        <div class="item-title" aria-hidden="true">
          {{@root.goTitle}}
        </div>
       </div>
     </div>
    </a>
  </div>
  <div class="date-selection-status visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>
  </div>
</div>
`);

// Month values are "YYYY-MM" strings in the adapter's calendar system,
// with 1-based months. See calendar-adapters.js.
function parseMonthValue(value) {
  const [year, month] = value.split("-").map((n) => parseInt(n, 10));
  return { year, month };
}

function formatMonthValue(year, month) {
  return `${year}-${month < 10 ? "0" : ""}${month}`;
}

const kMaxDaysInMonth = 31;
function getDateSelectorContext(today, tooLongAgo, resources, adapter) {
  let context = {
    month: [],
    monthTitle: resources.month,
    dayTitle: resources.day,
    goTitle: resources.go,
    dateSelectionLabel: resources.dateSelectionLabel || "Select date of last menstrual period",
  };

  // Up to 12 months back, dropping any that end before tooLongAgo
  const numMonths = 12;
  context.month = adapter
    .months(today, numMonths)
    .filter(
      (m) =>
        !adapter
          .toMoment(m.year, m.month, adapter.daysInMonth(m.year, m.month))
          .isBefore(tooLongAgo)
    )
    .map((m) => ({
    value: formatMonthValue(m.year, m.month),
    year: m.year,
    name: m.name,
    shortname: m.shortname,
  }));

  context.day = Array.from(
    {
      length: kMaxDaysInMonth,
    },
    (_v, k) => ({
      value: k,
      selected: k === 0 ? "selected" : "",
      name: k + 1,
    })
  );

  return context;
}

// options.adapter: calendar system adapter (see calendar-adapters.js)
// options.showMonth(year, month): move the page's calendar picker to a month
// options.formatDate(date): localized long form of a Date
// options.initialDate: optional Date to preselect
function attachDateSelector(page, options) {
  const $calculatorBlock = page.$el.find(".calculator-block");
  const adapter = options.adapter;

  const dateSelectorContext = getDateSelectorContext(
    options.today,
    options.tooLongAgo,
    options.calculatorResources,
    adapter
  );
  const $dateSelector = $$(
    dateSelectorContent(dateSelectorContext)
  ).insertBefore($calculatorBlock);

  const $months = page.$el.find(".select-month");
  const $days = page.$el.find(".select-day");
  const $go = page.$el.find(".date-choice-go");
  const $statusRegion = page.$el.find(".date-selection-status");

  function updateDaysForMonth(month) {
    const daySelect = app.smartSelect.get($days[0]);
    const curDay = parseInt(daySelect.$valueEl.text(), 10);
    const { year, month: monthNumber } = parseMonthValue(month);
    const daysInMonth = adapter.daysInMonth(year, monthNumber);
    const $options = $days.find("option");
    for (let i = 1; i <= kMaxDaysInMonth; i++) {
      // $options[0] is the placeholder, so $options[i] is day i
      const $option = $$($options[i]);
      const dayDate = i <= daysInMonth && adapter.toMoment(year, monthNumber, i);
      const disable =
        !dayDate ||
        daysToToday(dayDate) < 0 ||
        dayDate.isBefore(options.tooLongAgo);
      // If selected day isn't in month, select [0]th placeholder.
      if (i === curDay && disable && $option.prop("selected")) {
        $option.prop("selected", false);
        $$($options[0]).prop("selected", true);
        daySelect.$valueEl.text("");
      }
      $option.prop("disabled", disable);
    }
  }

  function getSelectedDate() {
    const month = $months.find("select").val();
    const day = 1 + parseInt($days.find("select").val(), 10);
    return {
      valid: month && day,
      month: month,
      day: day,
    };
  }

  function syncCalendarToMenu(selectedDate) {
    const { year, month } = parseMonthValue(selectedDate.month);
    options.showMonth(year, month);
  }

  function updateUI() {
    const selectedDate = getSelectedDate();
    updateDaysForMonth(selectedDate.month);

    if (selectedDate.valid) {
      $go.removeClass("disabled");
      $go.attr("aria-disabled", "false");
      $go.attr("tabindex", "0");
      // Announce the selected date to screen readers. Without a localized
      // dateSelectedMessage template, announce just the localized date.
      const { year, month } = parseMonthValue(selectedDate.month);
      const dateText = options.formatDate(
        adapter.toMoment(year, month, selectedDate.day).toDate()
      );
      const template = options.calculatorResources.dateSelectedMessage;
      const statusMessage = template
        ? new MessageFormat().compile(template)({ DATE: dateText })
        : dateText;
      $statusRegion.text(statusMessage);
    } else {
      $go.addClass("disabled");
      $go.attr("aria-disabled", "true");
      $go.attr("tabindex", "-1");
      // Clear status when invalid
      $statusRegion.text("");
    }
    syncCalendarToMenu(selectedDate);
  }

  const app = getApp();
  if (app && app.smartSelect) {
    const smartSelectEvents = createSmartSelectAccessibilityHandlers();

    const monthSelect = app.smartSelect.create({
      el: $months[0],
      pageTitle: dateSelectorContext.monthTitle,
      closeOnSelect: true,
      openIn: "popup",
      on: smartSelectEvents
    });

    $months.on("change", "select", function () {
      updateUI();
    });

    const daySelect = app.smartSelect.create({
      el: $days[0],
      pageTitle: dateSelectorContext.dayTitle,
      closeOnSelect: true,
      openIn: "popup",
      on: smartSelectEvents
    });

    $days.on("change", "select", function () {
      updateUI();
    });

    if (options.initialDate) {
      const { year, month, day } = adapter.fromDate(options.initialDate);
      const monthValue = formatMonthValue(year, month);
      if ($months.find(`option[value="${monthValue}"]`).length) {
        monthSelect.setValue(monthValue);
        daySelect.setValue(String(day - 1));
      }
    }
  }

  $go.on("click", function (e) {
    const selectedDate = getSelectedDate();
    // Check both disabled class and aria-disabled for accessibility
    const isDisabled = $go.hasClass("disabled") || $go.attr("aria-disabled") === "true";
    
    if (isDisabled) {
      e.preventDefault();
      // Announce why action can't be performed
      const errorMessage = options.calculatorResources.selectDateFirstMessage || 
        "Please select both month and day first";
      $statusRegion.text(errorMessage);
      return false;
    }
    
    if (selectedDate.valid) {
      const { year, month } = parseMonthValue(selectedDate.month);
      const date = adapter.toMoment(year, month, selectedDate.day);
      options.goToResultsPage(date.toDate());
    }
  });

  updateUI();
}

export { attachDateSelector };
