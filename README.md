# The 45-Day Clock

What a large buyer's payment terms actually cost an Indian MSME — and the statutory
leverage the supplier already holds without knowing it.

**→ [Use it live](https://drakeshnag-rjo.github.io/msme-45-day-clock/)** &nbsp;·&nbsp;
no install, no sign-up, nothing leaves your browser.

Built against the highest-scored problem on
[Razorpay's Fix My Itch](https://razorpay.com/m/fix-my-itch/):

> **"Why can't SMEs negotiate favorable payment terms with large buyers?"** — B2B Services, Itch Score **82.8**

## The reframe

That question reads as a power problem: small supplier, big buyer, no leverage. It is
mostly an **information** problem. Indian micro and small enterprises already hold
statutory leverage, and routinely sign terms that are void by law because nobody has
ever put the arithmetic in front of them.

**1. Net 90 is not enforceable.** Section 15 of the MSMED Act 2006 prohibits any
agreement requiring payment later than 45 days from acceptance. Sign Net 90 and the
agreement is void as to the extra 45 days — payment fell due on day 45, and you have
been owed interest since day 46.

**2. The interest is not trivial.** Section 16 provides compound interest, with monthly
rests, at **three times the RBI bank rate**. At the current 5.50% bank rate that is
**16.50% a year, compounding** — roughly 17.8% effective. Most suppliers never invoice a
rupee of it.

**3. Stalling costs the buyer more than it costs you.** Under section 43B(h) of the
Income Tax Act, a sum payable to a micro or small enterprise beyond the section 15 limit
is deductible only in the year it is actually paid. On a ₹10L invoice that pulls roughly
**₹2.5L of tax forward** into the buyer's current year, against perhaps ₹64,000 the wait
costs you. **The delay is around four times more painful for them.** That is the
negotiating position, and it belongs in a conversation with their finance team rather
than with procurement.

**4. Leverage is seasonal, and nobody says so.** Section 43B(h) only bites on amounts
unpaid when the year closes on 31 March. So an invoice raised in April needs the buyer
to be **306 days** late before the deduction is disallowed. The identical invoice raised
in March bites **immediately**. Same goods, same terms, same buyer — a completely
different bargaining position, decided by the calendar. The tool sweeps the invoice month
across the year and shows exactly which months carry leverage.

## What it does

- Applies the section 15 ceiling and shows how much of your agreed term is void.
- Computes section 16 interest month by month, with the schedule a demand notice needs.
- Classifies your enterprise against the revised 2025 thresholds, and tells you plainly
  when you are **not** protected — medium enterprises and unregistered suppliers get
  nothing, and traders keep the interest but lose the 43B(h) lever.
- Prices the buyer's 43B(h) exposure and expresses it as a leverage ratio.
- Maps how that leverage varies with the month you invoice.
- Ranks what you can actually do — wait, grant a discount, discount the invoice on
  TReDS, or invoice the interest and hold — on present value at your own cost of capital.
- Prices the early-payment discount they are angling for, and gives you the largest
  discount worth granting.
- Drafts the demand letter, with the statutory basis and the arithmetic in it.

## Layout

```
src/msmed.js       Classification, the 45-day clock, s.16 interest. No dependencies.
src/leverage.js    43B(h) exposure, seasonality, discount maths, option ranking.
src/notice.js      Drafts the demand letter from the computed position.
web/index.html     The app. Reads the engine from the same scope.
build.js           Inlines src/ into a single self-contained docs/index.html.
docs/index.html    The built app — one file, no dependencies. Served by Pages.
test/              53 tests, node:test, no dependencies.
scripts/demo.js    Prints a worked scenario to the terminal.
```

## Running it

```sh
node --test "test/*.test.js"   # 53 tests
node build.js                  # -> docs/index.html
node scripts/demo.js           # worked example
```

## How the tests are written

Nothing asserts against the engine's own output:

- **Hand-computed values.** ₹10L overdue by 90 days accrues exactly
  `1,000,000 × (1.01375³ − 1)`; a Net 90 invoice accepted on 1 April 2026 falls due on
  16 May 2026, not 30 June.
- **Exact identities.** The break-even discount, run back through the annualised-cost
  formula, must return your cost of capital precisely — checked across twenty
  rate-and-tenor combinations. Whole-month interest must equal the closed form
  `(1 + r/12)ⁿ`.
- **Boundaries.** Classification is asserted exactly on the revised 2025 thresholds,
  including the case that catches traders out: low investment with high turnover pushes
  you up a tier and out of protection.
- **The page is executed.** `test/ui.test.js` builds the bundle, runs the page's script
  against a minimal DOM, and asserts the cells are populated, that no colour is defined
  only inside a media query, and that nothing external is referenced.

The seasonality finding came out of a sanity run, not a test — the demo output made it
obvious that an April invoice and a February invoice were not remotely the same
instrument. It became a feature.

## Sources

Verified August 2026: MSMED Act 2006 ss.2(n), 15, 16; classification notification
S.O. 1364(E) of 21 March 2025, effective 1 April 2025; section 43B(h) of the Income Tax
Act 1961, introduced by the Finance Act 2023 and effective from AY 2024-25, applying to
micro and small enterprises only and not to traders; RBI bank rate and MSF at 5.50% per
the August 2026 policy statement.

## Limits

Whole 30-day months compound and the trailing part-month accrues simple, pro-rated over
30 days; the statute prescribes no day-count, so reconcile against your auditor's basis.
The bank rate is treated as constant, whereas section 16 strictly applies the rate
notified from time to time. Option ranking assumes the buyer actually pays on the date
you enter. This is a computation from the figures you supply, not legal or tax advice —
have the letter reviewed before sending it.
