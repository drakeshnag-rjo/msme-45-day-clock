// Drafts the letter the supplier has to send but usually doesn't.
//
// This is a template that states a computed position, not legal advice, and it
// says so in the output. The value is that it puts the statutory basis and the
// arithmetic in front of the buyer's finance team in the form they respond to.

import { isoDate } from './msmed.js';

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

export function draftDemand({
  assessment,
  supplierName = '[Your business name]',
  buyerName = '[Buyer name]',
  invoiceNumber = '[Invoice number]',
  udyamNumber = '[Your Udyam registration number]',
}) {
  const { position, exposure } = assessment;
  const { timing, interest } = position;

  if (!position.protections.msmedDelayedPayment) {
    return [
      'No statutory demand is available on these facts.',
      '',
      ...position.protections.blockers.map((b) => `- ${b}`),
      '',
      'A commercial follow-up is still worth sending, but it cannot rely on',
      'sections 15 and 16 of the MSMED Act.',
    ].join('\n');
  }

  const lines = [
    `Subject: Invoice ${invoiceNumber} — overdue payment and interest under section 16, MSMED Act 2006`,
    '',
    `Dear ${buyerName},`,
    '',
    `We refer to invoice ${invoiceNumber} for ${inr(position.invoiceAmount)}, in respect of goods or`,
    `services accepted on ${isoDate(assessment.input.acceptanceDate)}.`,
    '',
    `${supplierName} is registered as a ${position.category} enterprise under the MSMED Act 2006`,
    `(Udyam ${udyamNumber}) and is therefore a "supplier" within the meaning of section 2(n).`,
    '',
  ];

  if (timing.cappedBy) {
    lines.push(
      `The payment period recorded between us is ${timing.requestedDays} days. Under section 15 of the Act,`,
      `no agreement may require payment later than ${timing.allowedDays} days from acceptance, and the`,
      `agreement is void to the extent of the additional ${timing.daysVoided} days.`,
      '',
    );
  }

  lines.push(
    `Payment accordingly fell due on ${isoDate(timing.dueDate)}. The amount has now been`,
    `outstanding for ${position.daysOverdue} days beyond that date.`,
    '',
    `Section 16 provides for compound interest, with monthly rests, at three times the bank`,
    `rate notified by the Reserve Bank of India. At the current bank rate that is`,
    `${interest.annualRatePct.toFixed(2)}% per annum, giving interest of ${inr(interest.interest)}`,
    `and a total presently due of ${inr(position.totalClaimable)}.`,
    '',
  );

  if (exposure.disallowed) {
    lines.push(
      `We would also note, without prejudice, that under section 43B(h) of the Income Tax Act`,
      `1961 a sum payable to a micro or small enterprise beyond the section 15 period is`,
      `deductible only in the year of actual payment. On the present facts approximately`,
      `${inr(exposure.disallowedAmount)} would fall to be disallowed in your accounts for the year`,
      `ending ${exposure.yearEndIso}.`,
      '',
    );
  }

  lines.push(
    `We would be grateful for settlement of ${inr(position.totalClaimable)} within 15 days of this`,
    `letter. We would much rather resolve this directly than refer the matter to the Micro and`,
    `Small Enterprises Facilitation Council through the MSME Samadhaan portal.`,
    '',
    'Yours faithfully,',
    supplierName,
    '',
    '---',
    'Draft template generated from the figures you entered. Have it reviewed before',
    'sending, and confirm the acceptance date and bank rate against your own records.',
  );

  return lines.join('\n');
}
