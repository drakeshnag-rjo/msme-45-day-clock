// What the delay costs each side, and which option the supplier should take.
//
// The asymmetry this module exists to expose: a buyer stalling on a micro or
// small supplier is not getting free credit. Under s.43B(h) of the Income Tax
// Act the deduction is disallowed until the year of actual payment, so the
// stall pulls a large tax payment forward. That is the supplier's leverage, and
// almost none of them know they hold it.

import {
  statutoryPosition,
  toDate,
  addDays,
  daysBetween,
  isoDate,
  BANK_RATE_PCT,
  MAX_AGREED_DAYS,
  NO_AGREEMENT_DAYS,
} from './msmed.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Effective corporate rate under s.115BAA: 22% + 10% surcharge + 4% cess. */
export const DEFAULT_BUYER_TAX_RATE_PCT = 25.168;

/** Indian FY ends 31 March. Returns the 31 March that closes the year `date` falls in. */
export function fiscalYearEnd(date) {
  const d = toDate(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0-based; April is 3
  return new Date(Date.UTC(month >= 3 ? year + 1 : year, 2, 31));
}

/**
 * The buyer's exposure under s.43B(h).
 *
 * It only bites when the invoice is BOTH past the s.15 limit AND still unpaid
 * when the financial year closes. Paying late but before 31 March costs the
 * buyer nothing here — a distinction most summaries of the section skip, and
 * one that changes when the supplier's leverage is real.
 */
export function section43BhExposure({
  invoiceAmount,
  invoiceDate,
  dueDate,
  expectedPaymentDate,
  buyerTaxRatePct = DEFAULT_BUYER_TAX_RATE_PCT,
  applies = true,
}) {
  const yearEnd = fiscalYearEnd(invoiceDate);
  const paidBeyondLimit = daysBetween(dueDate, expectedPaymentDate) > 0;
  const unpaidAtYearEnd = daysBetween(yearEnd, expectedPaymentDate) > 0;
  const disallowed = applies && paidBeyondLimit && unpaidAtYearEnd;

  const taxPulledForward = disallowed ? invoiceAmount * (buyerTaxRatePct / 100) : 0;

  // The buyer does get the deduction back, in the year it actually pays. The
  // real cost is carrying that tax in the meantime.
  const deductionRecoveredOn = disallowed ? fiscalYearEnd(expectedPaymentDate) : null;
  const carryDays = disallowed ? daysBetween(yearEnd, deductionRecoveredOn) : 0;

  return {
    applies,
    disallowed,
    paidBeyondLimit,
    unpaidAtYearEnd,
    yearEnd,
    yearEndIso: isoDate(yearEnd),
    disallowedAmount: disallowed ? invoiceAmount : 0,
    buyerTaxRatePct,
    taxPulledForward,
    deductionRecoveredOn,
    carryDays,
    reason: !applies
      ? 's.43B(h) does not reach this supply'
      : disallowed
        ? 'Unpaid past the s.15 limit at year end — deduction deferred to the year of payment'
        : paidBeyondLimit
          ? 'Late, but settled before 31 March — the deduction still lands in the same year'
          : 'Within the s.15 limit — no disallowance',
  };
}

/**
 * Statutory leverage is seasonal, and this is the part nobody mentions.
 *
 * Because s.43B(h) only bites on amounts still unpaid when the year closes, an
 * invoice raised in April needs the buyer to be roughly twelve months late
 * before the deduction is disallowed. The same invoice raised in February needs
 * the buyer to be about two months late. Identical goods, identical terms,
 * wildly different bargaining position — decided entirely by the calendar.
 *
 * Returns one row per month of the financial year, holding the delay constant.
 */
export function leverageCalendar({
  invoiceAmount,
  agreedDays = MAX_AGREED_DAYS,
  hasWrittenAgreement = true,
  delayDaysAfterDue = 60,
  buyerTaxRatePct = DEFAULT_BUYER_TAX_RATE_PCT,
  applies = true,
  fyStartYear = 2026,
}) {
  const allowedDays = hasWrittenAgreement
    ? Math.min(agreedDays, MAX_AGREED_DAYS)
    : NO_AGREEMENT_DAYS;

  const rows = [];
  for (let i = 0; i < 12; i++) {
    const monthIndex = (3 + i) % 12; // the FY opens in April
    const year = monthIndex >= 3 ? fyStartYear : fyStartYear + 1;
    const invoiceDate = new Date(Date.UTC(year, monthIndex, 15));
    const dueDate = addDays(invoiceDate, allowedDays);
    const expectedPaymentDate = addDays(dueDate, delayDaysAfterDue);

    const exposure = section43BhExposure({
      invoiceAmount,
      invoiceDate,
      dueDate,
      expectedPaymentDate,
      buyerTaxRatePct,
      applies,
    });

    rows.push({
      monthIndex,
      month: MONTH_NAMES[monthIndex],
      invoiceDate,
      dueDate,
      expectedPaymentDate,
      hasLeverage: exposure.disallowed,
      taxPulledForward: exposure.taxPulledForward,
      // How late the buyer must be, from the due date, before 43B(h) engages.
      daysLateToTrigger: Math.max(0, daysBetween(dueDate, fiscalYearEnd(invoiceDate)) + 1),
    });
  }
  return rows;
}

/** What tying up the money costs the supplier, at its own cost of capital. */
export function carryCost({ invoiceAmount, days, costOfCapitalPct, dayCount = 365 }) {
  return invoiceAmount * (costOfCapitalPct / 100) * (days / dayCount);
}

/**
 * The annualised cost of granting an early-payment discount.
 *
 * "2% off to be paid 50 days sooner" reads as a rounding error and prices at
 * roughly 15% a year. Suppliers routinely hand over more than their overdraft
 * would have cost them.
 */
export function annualisedDiscountCostPct({ discountPct, normalDays, discountDays, dayCount = 365 }) {
  const d = discountPct / 100;
  const daysEarly = normalDays - discountDays;
  if (!(daysEarly > 0) || !(d > 0) || d >= 1) return null;
  return (d / (1 - d)) * (dayCount / daysEarly) * 100;
}

/** The largest discount worth granting, given what money actually costs you. */
export function breakEvenDiscountPct({ costOfCapitalPct, normalDays, discountDays, dayCount = 365 }) {
  const daysEarly = normalDays - discountDays;
  if (!(daysEarly > 0)) return null;
  const x = (costOfCapitalPct / 100) * (daysEarly / dayCount);
  return (x / (1 + x)) * 100;
}

/** Present value of a receipt `days` away, at the supplier's cost of capital. */
export function npvAt(amount, days, costOfCapitalPct, dayCount = 365) {
  return amount / Math.pow(1 + costOfCapitalPct / 100, days / dayCount);
}

/**
 * Rank the four things a supplier can actually do, on present value today.
 * Every option is measured from the same acceptance date so they are comparable.
 */
export function rankOptions({
  invoiceAmount,
  acceptanceDate,
  expectedPaymentDate,
  dueDate,
  statutoryInterest,
  costOfCapitalPct,
  discountPct,
  discountDays,
  factoringRatePct,
  factoringDays = 2,
  canEnforce,
}) {
  const waitDays = daysBetween(acceptanceDate, expectedPaymentDate);
  const options = [];

  options.push({
    key: 'wait',
    label: 'Accept the terms and wait',
    receives: invoiceAmount,
    onDay: waitDays,
    npv: npvAt(invoiceAmount, waitDays, costOfCapitalPct),
    note: `Paid on ${isoDate(expectedPaymentDate)}.`,
  });

  if (discountPct > 0 && discountDays >= 0 && discountDays < waitDays) {
    const receives = invoiceAmount * (1 - discountPct / 100);
    options.push({
      key: 'discount',
      label: `Grant ${discountPct}% to be paid on day ${discountDays}`,
      receives,
      onDay: discountDays,
      npv: npvAt(receives, discountDays, costOfCapitalPct),
      note: `Costs ${(annualisedDiscountCostPct({ discountPct, normalDays: waitDays, discountDays }) ?? 0).toFixed(1)}% annualised.`,
    });
  }

  if (factoringRatePct > 0) {
    const fee = invoiceAmount * (factoringRatePct / 100) * ((waitDays - factoringDays) / 365);
    const receives = invoiceAmount - fee;
    options.push({
      key: 'factor',
      label: `Discount the invoice on TReDS at ${factoringRatePct}%`,
      receives,
      onDay: factoringDays,
      npv: npvAt(receives, factoringDays, costOfCapitalPct),
      note: `Fee of ${Math.round(fee).toLocaleString('en-IN')} for ${waitDays - factoringDays} days.`,
    });
  }

  if (canEnforce && statutoryInterest > 0) {
    const receives = invoiceAmount + statutoryInterest;
    options.push({
      key: 'enforce',
      label: 'Invoice the s.16 interest and hold the line',
      receives,
      onDay: waitDays,
      npv: npvAt(receives, waitDays, costOfCapitalPct),
      note: 'Assumes the buyer settles principal and interest on the same date.',
    });
  }

  const ranked = options.slice().sort((a, b) => b.npv - a.npv);
  const best = ranked[0];
  const baseline = options.find((o) => o.key === 'wait');
  for (const o of ranked) o.gainVsWaiting = o.npv - baseline.npv;

  return { ranked, best, baseline };
}

/** One call producing the full picture for a single invoice. */
export function assess(input) {
  const {
    invoiceAmount,
    acceptanceDate,
    asOfDate,
    expectedPaymentDate,
    costOfCapitalPct = 14,
    discountPct = 2,
    discountDays = 10,
    factoringRatePct = 9,
    buyerTaxRatePct = DEFAULT_BUYER_TAX_RATE_PCT,
    bankRatePct = BANK_RATE_PCT,
  } = input;

  const position = statutoryPosition({ ...input, bankRatePct });

  const exposure = section43BhExposure({
    invoiceAmount,
    invoiceDate: acceptanceDate,
    dueDate: position.timing.dueDate,
    expectedPaymentDate,
    buyerTaxRatePct,
    applies: position.protections.section43Bh,
  });

  const waitDays = daysBetween(acceptanceDate, expectedPaymentDate);
  const supplierCarry = carryCost({ invoiceAmount, days: waitDays, costOfCapitalPct });

  const options = rankOptions({
    invoiceAmount,
    acceptanceDate,
    expectedPaymentDate,
    dueDate: position.timing.dueDate,
    statutoryInterest: position.interest.interest,
    costOfCapitalPct,
    discountPct,
    discountDays,
    factoringRatePct,
    canEnforce: position.protections.msmedDelayedPayment,
  });

  const breakEven = breakEvenDiscountPct({
    costOfCapitalPct,
    normalDays: waitDays,
    discountDays,
  });
  const offeredCost = annualisedDiscountCostPct({
    discountPct,
    normalDays: waitDays,
    discountDays,
  });

  // Hold this buyer's actual lateness constant and sweep it across the year, to
  // show how much of the supplier's position is just the calendar.
  const acceptance = toDate(acceptanceDate);
  const calendar = leverageCalendar({
    invoiceAmount,
    agreedDays: input.agreedDays,
    hasWrittenAgreement: input.hasWrittenAgreement ?? true,
    delayDaysAfterDue: Math.max(0, daysBetween(position.timing.dueDate, expectedPaymentDate)),
    buyerTaxRatePct,
    applies: position.protections.section43Bh,
    fyStartYear: acceptance.getUTCMonth() >= 3 ? acceptance.getUTCFullYear() : acceptance.getUTCFullYear() - 1,
  });

  return {
    input,
    position,
    exposure,
    calendar,
    waitDays,
    supplierCarry,
    options,
    discount: {
      offeredPct: discountPct,
      offeredAnnualisedPct: offeredCost,
      breakEvenPct: breakEven,
      worthGranting: offeredCost != null && breakEven != null && discountPct <= breakEven,
    },
    // The single sentence that changes the negotiation.
    leverageRatio:
      supplierCarry > 0 ? exposure.taxPulledForward / supplierCarry : null,
  };
}
