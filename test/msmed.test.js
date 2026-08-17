import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  protections,
  appointedDay,
  delayedPaymentInterest,
  interestSchedule,
  statutoryPosition,
  statutoryRatePct,
  daysBetween,
  addDays,
  isoDate,
  BANK_RATE_PCT,
} from '../src/msmed.js';

const near = (a, b, eps = 0.01) =>
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} to be within ${eps} of ${b}`);

test('the statutory rate is three times the bank rate', () => {
  assert.equal(statutoryRatePct(5.5), 16.5);
  assert.equal(statutoryRatePct(BANK_RATE_PCT), 16.5);
});

/* ---------- classification (S.O. 1364(E), from 1 April 2025) ---------- */

test('classification sits exactly on the revised 2025 thresholds', () => {
  assert.equal(classify({ investmentCr: 2.5, turnoverCr: 10 }), 'micro');
  assert.equal(classify({ investmentCr: 25, turnoverCr: 100 }), 'small');
  assert.equal(classify({ investmentCr: 125, turnoverCr: 500 }), 'medium');
  assert.equal(classify({ investmentCr: 125.01, turnoverCr: 500 }), 'large');
});

test('exceeding EITHER limit pushes the enterprise up a tier', () => {
  // Low investment, high turnover — the trap for a trading business.
  assert.equal(classify({ investmentCr: 0.5, turnoverCr: 60 }), 'small');
  assert.equal(classify({ investmentCr: 0.5, turnoverCr: 300 }), 'medium');
  assert.equal(classify({ investmentCr: 0.5, turnoverCr: 900 }), 'large');
  // And the mirror case.
  assert.equal(classify({ investmentCr: 40, turnoverCr: 1 }), 'medium');
});

/* ---------- who is actually protected ---------- */

test('medium enterprises get no delayed-payment protection at all', () => {
  const p = protections({ category: 'medium', udyamRegistered: true });
  assert.equal(p.msmedDelayedPayment, false);
  assert.equal(p.section43Bh, false);
  assert.match(p.blockers[0], /Medium enterprises are outside/);
});

test('without Udyam you are not a supplier under s.2(n)', () => {
  const p = protections({ category: 'micro', udyamRegistered: false });
  assert.equal(p.msmedDelayedPayment, false);
  assert.match(p.blockers.join(' '), /Udyam/);
});

test('a trader keeps s.16 interest but loses the s.43B(h) lever', () => {
  const p = protections({ category: 'small', udyamRegistered: true, isTrader: true });
  assert.equal(p.msmedDelayedPayment, true);
  assert.equal(p.section43Bh, false);
  assert.match(p.blockers.join(' '), /Traders are outside s\.43B\(h\)/);
});

/* ---------- s.15: the 45-day ceiling ---------- */

test('Net 90 is void beyond day 45 for a protected supply', () => {
  const t = appointedDay({ acceptanceDate: '2026-04-01', agreedDays: 90, protectedSupply: true });
  assert.equal(t.requestedDays, 90);
  assert.equal(t.allowedDays, 45);
  assert.equal(t.cappedBy, 45);
  assert.equal(t.daysVoided, 45);
  assert.equal(isoDate(t.dueDate), '2026-05-16');
  assert.equal(isoDate(t.appointedDate), '2026-05-17');
});

test('a term inside the ceiling is honoured as agreed', () => {
  const t = appointedDay({ acceptanceDate: '2026-04-01', agreedDays: 30, protectedSupply: true });
  assert.equal(t.allowedDays, 30);
  assert.equal(t.cappedBy, null);
  assert.equal(t.daysVoided, 0);
});

test('with no written agreement the period is 15 days, not 45', () => {
  const t = appointedDay({
    acceptanceDate: '2026-04-01',
    agreedDays: 90,
    hasWrittenAgreement: false,
    protectedSupply: true,
  });
  assert.equal(t.allowedDays, 15);
  assert.equal(isoDate(t.dueDate), '2026-04-16');
});

test('an unprotected supply simply follows the contract', () => {
  const t = appointedDay({ acceptanceDate: '2026-04-01', agreedDays: 90, protectedSupply: false });
  assert.equal(t.allowedDays, 90);
  assert.equal(t.cappedBy, null);
});

/* ---------- s.16: compound interest with monthly rests ---------- */

test('IDENTITY: whole months compound at exactly (1 + r/12)^n', () => {
  const r = delayedPaymentInterest({ principal: 1000000, daysOverdue: 90 });
  assert.equal(r.months, 3);
  assert.equal(r.residualDays, 0);
  near(r.factor, Math.pow(1 + 0.165 / 12, 3), 1e-12);
  near(r.interest, 41819.79, 0.5); // independently: 1,000,000 x (1.01375^3 - 1)
});

test('a part month accrues simple, pro-rated over 30 days', () => {
  const r = delayedPaymentInterest({ principal: 1000000, daysOverdue: 45 });
  assert.equal(r.months, 1);
  assert.equal(r.residualDays, 15);
  const m = 0.165 / 12;
  near(r.factor, (1 + m) * (1 + m * 0.5), 1e-12);
});

test('compounding genuinely compounds — it exceeds simple interest', () => {
  const days = 365;
  const compound = delayedPaymentInterest({ principal: 1000000, daysOverdue: days });
  const simple = 1000000 * 0.165 * (days / 365);
  assert.ok(compound.interest > simple, 'compound must exceed simple over a year');
  // 16.5% nominal compounded monthly is ~17.81% effective.
  near((compound.factor - 1) * 100, (Math.pow(1 + 0.165 / 12, 12) - 1) * 100, 0.35);
});

test('nothing accrues before the appointed day', () => {
  for (const days of [0, -1, -60]) {
    const r = delayedPaymentInterest({ principal: 500000, daysOverdue: days });
    assert.equal(r.interest, 0);
    assert.equal(r.totalDue, 500000);
  }
});

test('interest rises monotonically with delay', () => {
  let previous = -1;
  for (let d = 0; d <= 720; d += 15) {
    const { interest } = delayedPaymentInterest({ principal: 250000, daysOverdue: d });
    assert.ok(interest >= previous, `interest fell at ${d} days`);
    previous = interest;
  }
});

test('the schedule reconciles with the closed-form total', () => {
  const principal = 1750000;
  const daysOverdue = 137;
  const rows = interestSchedule({ principal, daysOverdue });
  const total = delayedPaymentInterest({ principal, daysOverdue });
  near(rows.reduce((t, r) => t + r.interest, 0), total.interest, 0.01);
  near(rows[rows.length - 1].closing, total.totalDue, 0.01);
  assert.equal(rows.length, 5); // 4 whole months + a 17-day stub
  // Each row must open where the previous one closed.
  for (let i = 1; i < rows.length; i++) near(rows[i].opening, rows[i - 1].closing);
});

/* ---------- end to end ---------- */

test('a Net 90 invoice, 120 days old, priced in full', () => {
  const p = statutoryPosition({
    invoiceAmount: 1000000,
    acceptanceDate: '2026-04-01',
    agreedDays: 90,
    asOfDate: '2026-07-30', // 120 days after acceptance
    investmentCr: 1,
    turnoverCr: 6,
  });
  assert.equal(p.category, 'micro');
  assert.equal(p.protections.msmedDelayedPayment, true);
  assert.equal(p.protections.section43Bh, true);
  assert.equal(p.daysOutstanding, 120);
  // Due on day 45, not day 90 — so 75 days overdue, not 30.
  assert.equal(p.timing.allowedDays, 45);
  assert.equal(p.daysOverdue, 75);
  assert.ok(p.isOverdue);
  assert.ok(p.totalClaimable > 1000000);
  near(p.totalClaimable, 1000000 + p.interest.interest);
});

test('the same invoice from a medium enterprise claims nothing', () => {
  const p = statutoryPosition({
    invoiceAmount: 1000000,
    acceptanceDate: '2026-04-01',
    agreedDays: 90,
    asOfDate: '2026-07-30',
    investmentCr: 60,
    turnoverCr: 300,
  });
  assert.equal(p.category, 'medium');
  assert.equal(p.interest.interest, 0);
  assert.equal(p.totalClaimable, 1000000);
  assert.deepEqual(p.schedule, []);
  // The contract term stands, so it is not even overdue yet.
  assert.equal(p.timing.allowedDays, 90);
  assert.equal(p.daysOverdue, 30);
});

/* ---------- date handling ---------- */

test('date arithmetic is timezone-proof and inclusive of leap days', () => {
  assert.equal(daysBetween('2026-01-01', '2026-12-31'), 364);
  assert.equal(daysBetween('2028-02-01', '2028-03-01'), 29); // 2028 is a leap year
  assert.equal(isoDate(addDays('2026-04-01', 45)), '2026-05-16');
  assert.equal(daysBetween('2026-05-10', '2026-05-10'), 0);
});
