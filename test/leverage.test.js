import test from 'node:test';
import assert from 'node:assert/strict';
import { isoDate, daysBetween } from '../src/msmed.js';
import {
  fiscalYearEnd,
  section43BhExposure,
  carryCost,
  annualisedDiscountCostPct,
  breakEvenDiscountPct,
  npvAt,
  leverageCalendar,
  rankOptions,
  assess,
  DEFAULT_BUYER_TAX_RATE_PCT,
} from '../src/leverage.js';
import { draftDemand } from '../src/notice.js';

const near = (a, b, eps = 0.01) =>
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} to be within ${eps} of ${b}`);

/* ---------- the Indian financial year ---------- */

test('the financial year closes on 31 March', () => {
  assert.equal(isoDate(fiscalYearEnd('2026-05-10')), '2027-03-31');
  assert.equal(isoDate(fiscalYearEnd('2027-02-10')), '2027-03-31');
  assert.equal(isoDate(fiscalYearEnd('2026-04-01')), '2027-03-31'); // first day of FY
  assert.equal(isoDate(fiscalYearEnd('2026-03-31')), '2026-03-31'); // last day of FY
});

/* ---------- s.43B(h) ---------- */

const BASE_43B = {
  invoiceAmount: 1000000,
  invoiceDate: '2026-05-01',
  dueDate: '2026-06-15',
};

test('paying late but before 31 March costs the buyer nothing under 43B(h)', () => {
  // The distinction most summaries of the section miss.
  const e = section43BhExposure({ ...BASE_43B, expectedPaymentDate: '2027-01-15' });
  assert.equal(e.paidBeyondLimit, true);
  assert.equal(e.unpaidAtYearEnd, false);
  assert.equal(e.disallowed, false);
  assert.equal(e.taxPulledForward, 0);
  assert.match(e.reason, /settled before 31 March/);
});

test('still unpaid at year end and the deduction is deferred', () => {
  const e = section43BhExposure({ ...BASE_43B, expectedPaymentDate: '2027-06-15' });
  assert.equal(e.disallowed, true);
  assert.equal(e.disallowedAmount, 1000000);
  near(e.taxPulledForward, 1000000 * (DEFAULT_BUYER_TAX_RATE_PCT / 100), 0.01);
  assert.equal(isoDate(e.yearEnd), '2027-03-31');
  assert.equal(isoDate(e.deductionRecoveredOn), '2028-03-31');
  assert.ok(e.carryDays > 360);
});

test('inside the s.15 limit there is no disallowance', () => {
  const e = section43BhExposure({ ...BASE_43B, expectedPaymentDate: '2026-06-10' });
  assert.equal(e.paidBeyondLimit, false);
  assert.equal(e.disallowed, false);
  assert.match(e.reason, /Within the s\.15 limit/);
});

test('43B(h) does not reach a supply it does not apply to', () => {
  const e = section43BhExposure({ ...BASE_43B, expectedPaymentDate: '2027-06-15', applies: false });
  assert.equal(e.disallowed, false);
  assert.equal(e.taxPulledForward, 0);
  assert.match(e.reason, /does not reach/);
});

/* ---------- the seasonality of statutory leverage ---------- */

test('SEASONALITY: the same invoice, same lateness, only bites late in the year', () => {
  // 45-day terms, buyer 60 days late. Only invoices whose due date + 60 crosses
  // 31 March trigger the disallowance.
  const rows = leverageCalendar({ invoiceAmount: 1000000, agreedDays: 45, delayDaysAfterDue: 60 });
  assert.equal(rows.length, 12);
  assert.equal(rows[0].month, 'April'); // the FY opens in April

  const withLeverage = rows.filter((r) => r.hasLeverage).map((r) => r.month);
  assert.deepEqual(withLeverage, ['January', 'February', 'March']);

  // An April invoice needs the buyer to be the better part of a year late.
  const april = rows.find((r) => r.month === 'April');
  const february = rows.find((r) => r.month === 'February');
  assert.ok(april.daysLateToTrigger > 300, `April needed ${april.daysLateToTrigger}`);
  assert.ok(february.daysLateToTrigger < 60, `February needed ${february.daysLateToTrigger}`);
  assert.ok(april.daysLateToTrigger > february.daysLateToTrigger);
});

test('a longer delay widens the window of months that carry leverage', () => {
  const short = leverageCalendar({ invoiceAmount: 1000000, delayDaysAfterDue: 30 });
  const long = leverageCalendar({ invoiceAmount: 1000000, delayDaysAfterDue: 200 });
  const count = (rows) => rows.filter((r) => r.hasLeverage).length;
  assert.ok(count(long) > count(short));
  assert.equal(count(leverageCalendar({ invoiceAmount: 1e6, delayDaysAfterDue: 400 })), 12);
});

test('no calendar leverage at all where 43B(h) does not apply', () => {
  const rows = leverageCalendar({ invoiceAmount: 1000000, delayDaysAfterDue: 200, applies: false });
  assert.ok(rows.every((r) => !r.hasLeverage && r.taxPulledForward === 0));
});

/* ---------- discount economics ---------- */

test('2% to be paid 50 days sooner prices at 14.9% a year', () => {
  const cost = annualisedDiscountCostPct({ discountPct: 2, normalDays: 60, discountDays: 10 });
  near(cost, 14.898, 0.01); // (0.02/0.98) x (365/50)
});

test('IDENTITY: the break-even discount prices exactly at your cost of capital', () => {
  for (const k of [8, 11, 14, 18, 24]) {
    for (const [normalDays, discountDays] of [[60, 10], [90, 0], [45, 15], [120, 30]]) {
      const d = breakEvenDiscountPct({ costOfCapitalPct: k, normalDays, discountDays });
      const cost = annualisedDiscountCostPct({ discountPct: d, normalDays, discountDays });
      near(cost, k, 1e-9);
    }
  }
});

test('a discount is only worth granting below the break-even', () => {
  const args = { normalDays: 60, discountDays: 10 };
  const breakEven = breakEvenDiscountPct({ costOfCapitalPct: 14, ...args });
  near(breakEven, 1.8817, 0.001);
  assert.ok(annualisedDiscountCostPct({ discountPct: breakEven - 0.5, ...args }) < 14);
  assert.ok(annualisedDiscountCostPct({ discountPct: breakEven + 0.5, ...args }) > 14);
});

test('degenerate discount inputs return null rather than a nonsense rate', () => {
  assert.equal(annualisedDiscountCostPct({ discountPct: 2, normalDays: 10, discountDays: 10 }), null);
  assert.equal(annualisedDiscountCostPct({ discountPct: 0, normalDays: 60, discountDays: 10 }), null);
  assert.equal(breakEvenDiscountPct({ costOfCapitalPct: 14, normalDays: 10, discountDays: 30 }), null);
});

test('carry cost and present value behave', () => {
  near(carryCost({ invoiceAmount: 1000000, days: 365, costOfCapitalPct: 14 }), 140000);
  near(npvAt(110, 365, 10), 100, 1e-9);
  near(npvAt(100, 0, 14), 100, 1e-12);
});

/* ---------- choosing what to do ---------- */

test('options are ranked by present value and measured against waiting', () => {
  const r = rankOptions({
    invoiceAmount: 1000000,
    acceptanceDate: '2026-04-01',
    expectedPaymentDate: '2026-08-30',
    dueDate: '2026-05-16',
    statutoryInterest: 45000,
    costOfCapitalPct: 14,
    discountPct: 2,
    discountDays: 10,
    factoringRatePct: 9,
    canEnforce: true,
  });
  assert.equal(r.ranked.length, 4);
  for (let i = 1; i < r.ranked.length; i++) {
    assert.ok(r.ranked[i - 1].npv >= r.ranked[i].npv, 'ranking is not descending');
  }
  assert.equal(r.baseline.key, 'wait');
  near(r.baseline.gainVsWaiting, 0, 1e-9);
  // Enforcing collects the same principal plus interest on the same date, so it
  // must beat simply waiting.
  const enforce = r.ranked.find((o) => o.key === 'enforce');
  assert.ok(enforce.gainVsWaiting > 0);
});

test('an unenforceable position drops the enforce option entirely', () => {
  const r = rankOptions({
    invoiceAmount: 1000000,
    acceptanceDate: '2026-04-01',
    expectedPaymentDate: '2026-08-30',
    dueDate: '2026-06-30',
    statutoryInterest: 0,
    costOfCapitalPct: 14,
    discountPct: 0,
    discountDays: 10,
    factoringRatePct: 0,
    canEnforce: false,
  });
  assert.equal(r.ranked.length, 1);
  assert.equal(r.ranked[0].key, 'wait');
});

/* ---------- end to end ---------- */

const SCENARIO = {
  invoiceAmount: 1000000,
  acceptanceDate: '2026-04-01',
  agreedDays: 90,
  asOfDate: '2026-07-30',
  expectedPaymentDate: '2027-06-30',
  investmentCr: 1,
  turnoverCr: 6,
  costOfCapitalPct: 14,
  discountPct: 2,
  discountDays: 10,
  factoringRatePct: 9,
};

test('assess() produces a coherent, fully populated picture', () => {
  const a = assess(SCENARIO);
  assert.equal(a.position.category, 'micro');
  assert.equal(a.position.timing.allowedDays, 45);
  assert.equal(a.position.daysOverdue, 75);
  assert.ok(a.position.interest.interest > 0);
  assert.equal(a.exposure.disallowed, true);
  assert.ok(a.options.ranked.length >= 3);
  assert.ok(a.discount.breakEvenPct > 0);
  assert.ok(a.supplierCarry > 0);
});

test('THE LEVERAGE: stalling costs the buyer more than it costs the supplier', () => {
  const a = assess(SCENARIO);
  // The buyer's pulled-forward tax dwarfs the supplier's carrying cost, which is
  // the whole reason the supplier has a negotiating position at all.
  assert.ok(a.leverageRatio > 1, `expected leverage > 1, got ${a.leverageRatio}`);
  assert.ok(a.exposure.taxPulledForward > a.supplierCarry);
});

test('a medium enterprise has no leverage, and the tool says so plainly', () => {
  const a = assess({ ...SCENARIO, investmentCr: 60, turnoverCr: 300 });
  assert.equal(a.position.category, 'medium');
  assert.equal(a.position.interest.interest, 0);
  assert.equal(a.exposure.disallowed, false);
  assert.equal(a.leverageRatio, 0);
  assert.ok(a.position.protections.blockers.length > 0);
});

/* ---------- the letter ---------- */

test('the demand letter states the capped period and the computed interest', () => {
  const a = assess(SCENARIO);
  const letter = draftDemand({ assessment: a, supplierName: 'Acme Tools', buyerName: 'BigCo Ltd' });
  assert.match(letter, /section 16/);
  assert.match(letter, /void to the extent of the additional 45 days/);
  assert.match(letter, /16\.50% per annum/);
  assert.match(letter, /43B\(h\)/);
  assert.match(letter, /Samadhaan/);
  assert.match(letter, /Have it reviewed before/);
  assert.ok(!letter.includes('undefined'), 'letter contains an unresolved value');
  assert.ok(!letter.includes('NaN'), 'letter contains NaN');
});

test('no statutory demand is drafted where none is available', () => {
  const a = assess({ ...SCENARIO, investmentCr: 60, turnoverCr: 300 });
  const letter = draftDemand({ assessment: a });
  assert.match(letter, /No statutory demand is available/);
  assert.match(letter, /Medium enterprises are outside/);
  assert.ok(!letter.includes('section 16 of the MSMED'));
});
