// The MSMED Act 2006, as it actually applies to a delayed invoice.
//
// Verified 2026-08:
//  - Classification: notification S.O. 1364(E) of 21 March 2025, effective
//    1 April 2025. Investment limits raised 2.5x, turnover limits doubled.
//  - s.2(n): a "supplier" is a MICRO or SMALL enterprise that has filed a
//    memorandum (Udyam). Medium enterprises get no delayed-payment protection.
//  - s.15: payment is due on the agreed date, which may not exceed 45 days from
//    acceptance. With no written agreement the period is 15 days.
//  - s.16: on default the buyer owes compound interest with MONTHLY RESTS at
//    three times the bank rate notified by the RBI, from the appointed day.
//  - RBI Bank Rate (and MSF) 5.50% as of the August 2026 policy.
//
// Pure functions throughout. Dates are handled in UTC so the arithmetic cannot
// drift with the machine's timezone.

export const BANK_RATE_PCT = 5.5; // RBI Bank Rate, August 2026
export const STATUTORY_MULTIPLE = 3; // s.16: "three times the bank rate"
export const MAX_AGREED_DAYS = 45; // s.15 ceiling
export const NO_AGREEMENT_DAYS = 15; // s.15 default

/** s.16 rate: 3 x 5.50% = 16.50% per annum, compounded monthly. */
export function statutoryRatePct(bankRatePct = BANK_RATE_PCT) {
  return bankRatePct * STATUTORY_MULTIPLE;
}

// Composite criteria — an enterprise must be within BOTH limits to sit in a tier.
export const TIERS = [
  { key: 'micro', label: 'Micro', investmentCr: 2.5, turnoverCr: 10 },
  { key: 'small', label: 'Small', investmentCr: 25, turnoverCr: 100 },
  { key: 'medium', label: 'Medium', investmentCr: 125, turnoverCr: 500 },
];

/**
 * Classify an enterprise. Exceeding EITHER limit pushes it up a tier, which is
 * why a low-investment, high-turnover trading business can find itself outside
 * the protection it assumed it had.
 */
export function classify({ investmentCr = 0, turnoverCr = 0 }) {
  for (const tier of TIERS) {
    if (investmentCr <= tier.investmentCr && turnoverCr <= tier.turnoverCr) return tier.key;
  }
  return 'large';
}

/**
 * Which protections actually apply.
 *
 * Three separate gates, and suppliers routinely assume all three are open when
 * one is shut: the tier must be micro or small, Udyam must be filed, and for
 * s.43B(h) the supplier must not be a trader.
 */
export function protections({ category, udyamRegistered = true, isTrader = false }) {
  const tierCovered = category === 'micro' || category === 'small';
  const msmedDelayedPayment = tierCovered && udyamRegistered;

  const blockers = [];
  if (!tierCovered) {
    blockers.push(
      category === 'medium'
        ? 'Medium enterprises are outside the s.2(n) definition of "supplier" — the delayed-payment provisions do not apply.'
        : 'Only micro and small enterprises are protected.',
    );
  }
  if (!udyamRegistered) {
    blockers.push('Without a filed Udyam memorandum you are not a "supplier" under s.2(n).');
  }

  const traderBlocked = msmedDelayedPayment && isTrader;
  if (traderBlocked) {
    blockers.push('Traders are outside s.43B(h) — it reaches manufacturers and service providers.');
  }

  return {
    msmedDelayedPayment, // s.15 ceiling + s.16 interest
    section43Bh: msmedDelayedPayment && !isTrader, // buyer's disallowed deduction
    blockers,
  };
}

/* ---------- dates ---------- */

export function toDate(value) {
  if (value instanceof Date) return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(date, days) {
  const out = new Date(toDate(date).getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export function daysBetween(from, to) {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86400000);
}

export function isoDate(date) {
  return toDate(date).toISOString().slice(0, 10);
}

/**
 * When payment was actually due, and from when interest runs.
 *
 * The important behaviour: an agreed period longer than 45 days is not honoured.
 * s.15 caps it, so "Net 90" on a protected supply is void beyond day 45 and
 * interest starts on day 46 regardless of what was signed.
 */
export function appointedDay({
  acceptanceDate,
  agreedDays = MAX_AGREED_DAYS,
  hasWrittenAgreement = true,
  protectedSupply = true,
}) {
  const requested = hasWrittenAgreement ? agreedDays : NO_AGREEMENT_DAYS;

  // Unprotected supplies simply follow the contract.
  const allowedDays = protectedSupply ? Math.min(requested, MAX_AGREED_DAYS) : requested;
  const cappedBy = protectedSupply && requested > MAX_AGREED_DAYS ? MAX_AGREED_DAYS : null;

  const dueDate = addDays(acceptanceDate, allowedDays);
  return {
    requestedDays: requested,
    allowedDays,
    cappedBy,
    daysVoided: cappedBy == null ? 0 : requested - MAX_AGREED_DAYS,
    hasWrittenAgreement,
    dueDate,
    appointedDate: addDays(dueDate, 1), // interest runs from the day after
  };
}

/**
 * s.16 interest: compound, with monthly rests.
 *
 * Convention, stated because the statute does not: whole 30-day months compound,
 * and the trailing part-month accrues simple at the same monthly rate, pro-rated
 * over 30 days. Reported explicitly so the figure can be reconciled against a
 * lender's or auditor's own basis.
 */
export function delayedPaymentInterest({
  principal,
  daysOverdue,
  bankRatePct = BANK_RATE_PCT,
}) {
  const annualRatePct = statutoryRatePct(bankRatePct);
  const monthlyRate = annualRatePct / 100 / 12;

  if (!(daysOverdue > 0) || !(principal > 0)) {
    return {
      annualRatePct,
      monthlyRate,
      months: 0,
      residualDays: 0,
      factor: 1,
      interest: 0,
      totalDue: Math.max(0, principal),
    };
  }

  const months = Math.floor(daysOverdue / 30);
  const residualDays = daysOverdue % 30;
  const factor = Math.pow(1 + monthlyRate, months) * (1 + (monthlyRate * residualDays) / 30);

  return {
    annualRatePct,
    monthlyRate,
    months,
    residualDays,
    factor,
    interest: principal * (factor - 1),
    totalDue: principal * factor,
  };
}

/** Month-by-month schedule, which is what a demand notice has to show. */
export function interestSchedule({ principal, daysOverdue, bankRatePct = BANK_RATE_PCT }) {
  const { monthlyRate, months, residualDays } = delayedPaymentInterest({
    principal,
    daysOverdue,
    bankRatePct,
  });
  const rows = [];
  let balance = principal;

  for (let m = 1; m <= months; m++) {
    const interest = balance * monthlyRate;
    rows.push({ period: `Month ${m}`, days: 30, opening: balance, interest, closing: balance + interest });
    balance += interest;
  }
  if (residualDays > 0) {
    const interest = balance * monthlyRate * (residualDays / 30);
    rows.push({
      period: `Part month (${residualDays}d)`,
      days: residualDays,
      opening: balance,
      interest,
      closing: balance + interest,
    });
    balance += interest;
  }
  return rows;
}

/** The complete statutory position on one invoice. */
export function statutoryPosition({
  invoiceAmount,
  acceptanceDate,
  agreedDays = MAX_AGREED_DAYS,
  hasWrittenAgreement = true,
  asOfDate,
  investmentCr = 0,
  turnoverCr = 0,
  udyamRegistered = true,
  isTrader = false,
  bankRatePct = BANK_RATE_PCT,
}) {
  const category = classify({ investmentCr, turnoverCr });
  const cover = protections({ category, udyamRegistered, isTrader });

  const timing = appointedDay({
    acceptanceDate,
    agreedDays,
    hasWrittenAgreement,
    protectedSupply: cover.msmedDelayedPayment,
  });

  const daysOutstanding = daysBetween(acceptanceDate, asOfDate);
  const daysOverdue = Math.max(0, daysBetween(timing.dueDate, asOfDate));

  const interest = cover.msmedDelayedPayment
    ? delayedPaymentInterest({ principal: invoiceAmount, daysOverdue, bankRatePct })
    : delayedPaymentInterest({ principal: invoiceAmount, daysOverdue: 0, bankRatePct });

  return {
    category,
    protections: cover,
    timing,
    daysOutstanding,
    daysOverdue,
    isOverdue: daysOverdue > 0,
    interest,
    schedule: cover.msmedDelayedPayment
      ? interestSchedule({ principal: invoiceAmount, daysOverdue, bankRatePct })
      : [],
    invoiceAmount,
    totalClaimable: invoiceAmount + interest.interest,
  };
}
