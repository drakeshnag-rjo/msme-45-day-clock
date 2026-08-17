// Worked scenario. Run: node scripts/demo.js
import { assess } from '../src/leverage.js';
import { draftDemand } from '../src/notice.js';
import { isoDate } from '../src/msmed.js';

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const lakh = (n) => `₹${(n / 100000).toFixed(2)}L`;

const scenario = {
  invoiceAmount: 1000000,
  acceptanceDate: '2027-01-15',
  agreedDays: 90, // the buyer's "standard" Net 90
  asOfDate: '2027-05-30',
  expectedPaymentDate: '2027-06-30',
  investmentCr: 1,
  turnoverCr: 6,
  udyamRegistered: true,
  isTrader: false,
  costOfCapitalPct: 14,
  discountPct: 2,
  discountDays: 10,
  factoringRatePct: 9,
};

const a = assess(scenario);
const p = a.position;

console.log('=== ₹10L invoice · micro enterprise · buyer insists on Net 90 ===\n');
console.log('Your classification      ', p.category);
console.log('Buyer asked for          ', p.timing.requestedDays, 'days');
console.log('Law allows               ', p.timing.allowedDays, 'days  <- s.15 caps it');
console.log('Days of the term that are void', p.timing.daysVoided);
console.log('Payment actually fell due ', isoDate(p.timing.dueDate));
console.log('Days overdue today       ', p.daysOverdue);

console.log('\n--- What you can invoice ---');
console.log('Statutory rate           ', p.interest.annualRatePct.toFixed(2) + '% p.a., compounded monthly');
console.log('Interest accrued         ', inr(p.interest.interest));
console.log('Total claimable          ', lakh(p.totalClaimable));

console.log('\n--- What the delay costs each side ---');
console.log('Costs you (carry @14%)   ', inr(a.supplierCarry));
console.log('Costs the buyer (43B(h)) ', inr(a.exposure.taxPulledForward));
console.log('  reason:', a.exposure.reason);
console.log('LEVERAGE RATIO           ', a.leverageRatio.toFixed(2) + 'x',
            '<- the delay hurts them this many times more than you');

console.log('\n--- What should you actually do? ---');
for (const o of a.options.ranked) {
  console.log(
    ' ', o.label.padEnd(46),
    'PV', lakh(o.npv).padStart(9),
    '| vs waiting', (o.gainVsWaiting >= 0 ? '+' : '') + lakh(o.gainVsWaiting).padStart(9),
  );
}
console.log('  best:', a.options.best.label);

console.log('\n--- The discount they are angling for ---');
console.log('They want                ', a.discount.offeredPct + '% off to pay on day ' + scenario.discountDays);
console.log('Which costs you          ', a.discount.offeredAnnualisedPct.toFixed(1) + '% a year');
console.log('Largest discount worth it', a.discount.breakEvenPct.toFixed(2) + '%  (at your 14% cost of capital)');
console.log('Verdict                  ', a.discount.worthGranting ? 'worth granting' : 'REFUSE - you are paying over the odds');

console.log('\n--- Leverage is seasonal: same invoice, same buyer, different month ---');
for (const r of a.calendar) {
  const bar = r.hasLeverage ? '#'.repeat(20) : '';
  console.log(
    ' ', r.month.padEnd(10),
    r.hasLeverage ? 'LEVERAGE  ' + inr(r.taxPulledForward).padStart(11) : 'none'.padStart(21),
    ' buyer must be', String(r.daysLateToTrigger).padStart(4), 'days late to trigger', bar,
  );
}

console.log('\n--- Draft letter (first 12 lines) ---');
console.log(draftDemand({ assessment: a, supplierName: 'Acme Tools Pvt Ltd', buyerName: 'BigCo Ltd' })
  .split('\n').slice(0, 12).join('\n'));
