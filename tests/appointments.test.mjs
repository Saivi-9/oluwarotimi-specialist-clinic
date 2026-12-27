import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttemptLimiter, emailIsAvailable, handleAppointment } from '../lib/appointment-mail.ts';
import {
  buildAppointmentConfirmationSummary,
  buildAppointmentContactLinks,
  buildAppointmentIntakeRecord,
  buildAppointmentMailtoUrl,
  buildAppointmentPlainTextReceipt,
  buildAppointmentPrecheckSummary,
  buildAppointmentTriageNote,
  buildAppointmentWhatsAppUrl,
  buildClinicVisitPrepChecklist,
  classifyPreferredTimePeriod,
  detectAppointmentWeekday,
  detectRequestedClinicServices,
  evaluateClinicHoursWindow,
  evaluateAppointmentIntakeReadiness,
  formatAppointmentEmailBody,
  formatAppointmentWhatsAppMessage,
  formatPhoneForTelHref,
  recommendClinicCallbackWindow,
  hasOptionalEmail,
  isClinicOpenDay,
  isSundayPreferredTime,
  maskPhoneForDisplay,
  normalizeNigerianPhoneToE164,
  summarizeVisitReason,
  validateAppointment,
} from '../lib/appointment-validation.ts';

const details = { name: 'Preview Test', phone: '+234 800 000 0000', email: 'preview@example.com', reason: 'Routine review', preferredTime: 'Next Monday at 10 AM', company: '' };
const config = { enabled: 'true', apiKey: 'test-key-not-a-real-credential', from: 'Clinic <requests@example.com>' };
function request(body = details, headers = {}) {
  return new Request('https://clinic.example/api/appointments', { method: 'POST', headers: { Origin: 'https://clinic.example', 'Content-Type': 'application/json', 'Idempotency-Key': '12345678-1234-4234-8234-123456789012', ...headers }, body: JSON.stringify(body) });
}
const noSend = { fetch: async () => { assert.fail('No provider call should occur'); }, allowAttempt: () => true };

test('email remains disabled until explicitly enabled with both secrets', () => {
  assert.equal(emailIsAvailable({}), false);
  assert.equal(emailIsAvailable({ ...config, enabled: 'false' }), false);
  assert.equal(emailIsAvailable({ ...config, from: '' }), false);
  assert.equal(emailIsAvailable(config), true);
});

test('configuration exposes only availability and never credentials', async () => {
  const response = await handleAppointment(new Request('https://clinic.example/api/appointments'), config, noSend);
  assert.deepEqual(await response.json(), { emailAvailable: true });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('unconfigured delivery fails closed without contacting the provider', async () => {
  const response = await handleAppointment(request(), {}, noSend);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).sent, false);
});

test('validates and trims the same required fields for email and WhatsApp', () => {
  const normalized = validateAppointment({ ...details, name: '  Preview   Test  ', email: '  Preview@Example.COM ', reason: 'Line 1\r\n\r\n\r\n\r\nLine 2' });
  assert.equal(normalized.details.name, 'Preview Test');
  assert.equal(normalized.details.email, 'preview@example.com');
  assert.equal(normalized.details.reason, 'Line 1\n\nLine 2');
  for (const bad of [{ name: ' ' }, { phone: 'letters' }, { phone: '123456' }, { phone: '1'.repeat(16) }, { phone: '080+1234567' }, { phone: '++2348000000000' }, { phone: '(234 800 000 0000' }, { phone: '234) 800 000 0000' }, { phone: '() 234 800 000 0000' }, { phone: '( ) 234 800 000 0000' }, { phone: '(-) 234 800 000 0000' }, { phone: '((234)) 800 000 0000' }, { phone: '234--800-0000' }, { phone: '234..800.0000' }, { phone: '-234 800 000 0000' }, { phone: '+234 800 000 0000-' }, { phone: '.234 800 000 0000' }, { phone: '+-234 800 000 0000' }, { phone: '+.234 800 000 0000' }, { email: 'bad@' }, { email: `${'a'.repeat(65)}@example.com` }, { email: `user@${'a'.repeat(64)}.com` }, { email: 'user@example.123' }, { email: 'user..name@example.com' }, { email: '.user@example.com' }, { email: 'user.@example.com' }, { email: 'user@-example.com' }, { email: 'user@example-.com' }, { email: 'user@example.c' }, { email: 'user@example.com.' }, { reason: ' ' }, { reason: 'a'.repeat(501) }, { preferredTime: '' }, { name: 'A\nB' }, { name: 'A\x00B' }, { preferredTime: 'Monday\x0710am' }, { reason: 'Checkup\x00' }]) {
    assert.equal(validateAppointment({ ...details, ...bad }).ok, false, JSON.stringify(bad));
  }
  assert.equal(validateAppointment({ ...details, email: '' }).ok, true);
  assert.equal(validateAppointment(null).ok, false);
});

test('rejects malformed, cross-origin, oversized and honeypot requests without sending', async () => {
  const cases = [
    [request(details, { Origin: 'https://unrelated.example' }), 403],
    [request(details, { Origin: '' }), 403],
    [request(details, { 'Content-Type': 'text/plain' }), 415],
    [request(details, { 'Idempotency-Key': 'bad' }), 400],
    [request({ ...details, company: 'spam' }), 400],
    [request({ ...details, phone: 'wrong' }), 400],
    [request({ ...details, reason: 'a'.repeat(9000) }), 413],
    [new Request('https://clinic.example/api/appointments', { method: 'POST', headers: { Origin: 'https://clinic.example', 'Content-Type': 'application/json', 'Idempotency-Key': '12345678-1234-4234-8234-123456789012' }, body: '{broken' }), 400],
  ];
  for (const [input, status] of cases) assert.equal((await handleAppointment(input, config, noSend)).status, status);
});

test('uses a fixed clinic recipient, plain text, timeout and idempotency key', async () => {
  let calls = 0;
  const response = await handleAppointment(request({ ...details, to: 'attacker@example.com' }, { 'Content-Type': 'Application/JSON; charset=utf-8' }), config, {
    allowAttempt: () => true,
    fetch: async (url, init) => {
      calls++;
      assert.equal(url, 'https://api.resend.com/emails');
      const body = JSON.parse(init.body);
      assert.deepEqual(body.to, ['folorunsooluwarotimi@gmail.com']);
      assert.equal(body.subject, 'Routine clinic visit request');
      assert.equal(body.reply_to, details.email);
      assert.match(body.text, /not a confirmed appointment/);
      assert.match(body.text, /Next Monday at 10 AM/);
      assert.equal(body.html, undefined);
      assert.equal(init.headers['Idempotency-Key'], 'clinic-visit-12345678-1234-4234-8234-123456789012');
      assert.ok(init.signal);
      return Response.json({ id: 'mock-provider-id' });
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(await response.json(), { sent: true });
});

test('provider errors and ambiguous responses are never reported as sent', async () => {
  const failures = [
    async () => new Response('Provider details must not reach the client', { status: 429 }),
    async () => Response.json({ unexpected: true }),
    async () => new Response('not JSON'),
    async () => { throw new Error('private provider failure'); },
  ];
  for (const fakeFetch of failures) {
    const response = await handleAppointment(request(), config, { allowAttempt: () => true, fetch: fakeFetch });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { sent: false });
  }
});

test('rate limit blocks excess attempts and expires after fifteen minutes', async () => {
  let time = 1000;
  const allow = createAttemptLimiter(() => time);
  for (let i = 0; i < 5; i++) assert.equal(allow('test-client'), true);
  assert.equal(allow('test-client'), false);
  assert.equal(allow('different-client'), true);
  time += 15 * 60 * 1000;
  assert.equal(allow('test-client'), true);
  const blocked = await handleAppointment(request(), config, { ...noSend, allowAttempt: () => false });
  assert.equal(blocked.status, 429);
});

test('formats routine WhatsApp appointment summary and builds encoded wa.me URL', () => {
  const withEmail = formatAppointmentWhatsAppMessage(details);
  assert.match(withEmail, /not yet confirmed/);
  assert.match(withEmail, /Name: Preview Test/);
  assert.match(withEmail, /Email: preview@example\.com/);

  const withoutEmail = formatAppointmentWhatsAppMessage({ ...details, email: '' });
  assert.doesNotMatch(withoutEmail, /Email:/);

  const waUrl = new URL(buildAppointmentWhatsAppUrl(details));
  assert.equal(waUrl.origin, 'https://wa.me');
  assert.equal(waUrl.pathname, '/2348034106928');
  assert.equal(waUrl.searchParams.get('text'), withEmail);
});

test('formats routine email body and masks phone numbers for confirmation display', () => {
  const body = formatAppointmentEmailBody({ ...details, email: '' });
  assert.match(body, /not a confirmed appointment/);
  assert.match(body, /Email: Not provided/);
  assert.match(body, /Preferred day\/time \(Akure, WAT\): Next Monday at 10 AM/);

  assert.equal(maskPhoneForDisplay('+234 803 410 6928'), '+234 •••• 6928');
  assert.equal(maskPhoneForDisplay('0803 410 6928'), '080 •••• 6928');
  assert.equal(maskPhoneForDisplay('12345'), '***');
});

test('checks optional email presence and summarizes multiline visit reasons cleanly', () => {
  assert.equal(hasOptionalEmail(details), true);
  assert.equal(hasOptionalEmail({ ...details, email: '' }), false);
  assert.equal(summarizeVisitReason('Follow-up\n  ECG   review', 80), 'Follow-up ECG review');
  const truncated = summarizeVisitReason('A'.repeat(100), 20);
  assert.equal(truncated.length, 20);
  assert.ok(truncated.endsWith('…'));
});

test('builds redacted confirmation summary and mailto fallback URL', () => {
  const summary = buildAppointmentConfirmationSummary({
    ...details,
    phone: '+234 803 410 6928',
    email: '',
    reason: 'Follow-up\n  blood pressure   review after medication change',
  }, 30);
  assert.deepEqual(summary, {
    visitorName: 'Preview Test',
    maskedPhone: '+234 •••• 6928',
    hasEmail: false,
    preferredTime: 'Next Monday at 10 AM',
    reasonSummary: 'Follow-up blood pressure revi…',
  });

  const mailtoUrl = new URL(buildAppointmentMailtoUrl(details));
  assert.equal(mailtoUrl.protocol, 'mailto:');
  assert.equal(mailtoUrl.pathname, 'folorunsooluwarotimi@gmail.com');
  assert.equal(mailtoUrl.searchParams.get('subject'), 'Routine clinic visit request');
  assert.equal(mailtoUrl.searchParams.get('body'), formatAppointmentEmailBody(details));
  assert.doesNotMatch(mailtoUrl.search, /\+/);
});

test('formats dialable tel: URIs and bundles appointment contact links consistently', () => {
  assert.equal(formatPhoneForTelHref('  +234 (803) 410-6928  '), 'tel:+2348034106928');
  assert.equal(formatPhoneForTelHref('0803 410 6928'), 'tel:08034106928');
  assert.equal(formatPhoneForTelHref('123456'), null);
  assert.equal(formatPhoneForTelHref('1'.repeat(16)), null);

  const links = buildAppointmentContactLinks(details);
  assert.equal(links.clinicTelHref, 'tel:+2348034106928');
  assert.equal(links.visitorTelHref, 'tel:+2348000000000');
  assert.equal(links.whatsappUrl, buildAppointmentWhatsAppUrl(details));
  assert.equal(links.mailtoUrl, buildAppointmentMailtoUrl(details));

  const customLinks = buildAppointmentContactLinks(
    { ...details, phone: 'invalid' },
    { emailRecipient: 'desk@clinic.example', emailSubject: 'Custom subject', clinicTelephone: 'tel:+2348001112222' },
  );
  assert.equal(customLinks.clinicTelHref, 'tel:+2348001112222');
  assert.equal(customLinks.visitorTelHref, null);
  assert.match(customLinks.mailtoUrl, /^mailto:desk@clinic\.example\?subject=Custom%20subject/);
});

test('normalizes Nigerian local and international phone numbers to E.164 and builds full intake records', () => {
  assert.equal(normalizeNigerianPhoneToE164('0803 410 6928'), '+2348034106928');
  assert.equal(normalizeNigerianPhoneToE164('234-901-234-5678'), '+2349012345678');
  assert.equal(normalizeNigerianPhoneToE164('  +44 20 7946 0958 '), '+442079460958');
  assert.equal(normalizeNigerianPhoneToE164('123456'), null);
  assert.equal(normalizeNigerianPhoneToE164('01 234 5678'), null);

  const built = buildAppointmentIntakeRecord(
    { ...details, phone: '0803 410 6928', email: '  Patient@Example.COM ' },
    { maxReasonLength: 20 },
  );
  assert.equal(built.ok, true);
  assert.equal(built.record.details.email, 'patient@example.com');
  assert.equal(built.record.e164Phone, '+2348034106928');
  assert.equal(built.record.summary.maskedPhone, '080 •••• 6928');
  assert.equal(built.record.links.visitorTelHref, 'tel:08034106928');

  const invalid = buildAppointmentIntakeRecord({ ...details, name: ' ' });
  assert.equal(invalid.ok, false);
});

test('classifies preferred time periods and builds redacted plain-text receipts', () => {
  assert.equal(classifyPreferredTimePeriod('Next Monday at 10 AM'), 'morning');
  assert.equal(classifyPreferredTimePeriod('Tuesday 12:30 pm'), 'afternoon');
  assert.equal(classifyPreferredTimePeriod('Wednesday 14:15'), 'afternoon');
  assert.equal(classifyPreferredTimePeriod('Thursday 6:00 PM'), 'evening');
  assert.equal(classifyPreferredTimePeriod('Friday 18:30'), 'evening');
  assert.equal(classifyPreferredTimePeriod('Saturday morning'), 'morning');
  assert.equal(classifyPreferredTimePeriod('Anytime midday'), 'afternoon');
  assert.equal(classifyPreferredTimePeriod('Late evening'), 'evening');
  assert.equal(classifyPreferredTimePeriod('Next week'), 'unspecified');

  const built = buildAppointmentIntakeRecord({
    ...details,
    phone: '+234 803 410 6928',
    preferredTime: 'Next Monday at 10 AM',
  });
  assert.equal(built.ok, true);
  const receipt = buildAppointmentPlainTextReceipt(built.record);
  assert.match(receipt, /Visit Request Summary \(Unconfirmed\)/);
  assert.match(receipt, /Contact: \+234 •••• 6928/);
  assert.match(receipt, /Preferred time: Next Monday at 10 AM \(morning\)/);
  assert.doesNotMatch(receipt, /803 410 6928/);
  assert.doesNotMatch(receipt, /preview@example\.com/);
});

test('detects Sunday preferred times, requested clinic services, and builds triage notes', () => {
  assert.equal(isSundayPreferredTime('Next Sunday at 10 AM'), true);
  assert.equal(isSundayPreferredTime('Sun morning'), true);
  assert.equal(isSundayPreferredTime('Sunny Monday morning'), false);
  assert.equal(isSundayPreferredTime('  '), false);

  assert.deepEqual(
    detectRequestedClinicServices('Follow-up blood pressure checkup and ECG or echocardiogram'),
    [
      'Cardiology consultation',
      'Blood pressure & risk assessment',
      'ECG',
      'Echocardiogram',
    ],
  );
  assert.deepEqual(detectRequestedClinicServices('Holter and cholesterol lab test'), [
    'Holter monitoring',
    'Laboratory testing',
  ]);
  assert.deepEqual(detectRequestedClinicServices('General enquiry'), []);

  const sundayNote = buildAppointmentTriageNote({
    preferredTime: 'Sunday 2:00 PM',
    reason: 'Routine ECG review',
  });
  assert.deepEqual(sundayNote, {
    period: 'afternoon',
    isSundayRequest: true,
    mentionedServices: ['Cardiology consultation', 'ECG'],
    advisory: 'No routine Sunday consultations; the clinic opens Monday–Saturday from 8:00 AM.',
  });

  const weekdayNote = buildAppointmentTriageNote({
    preferredTime: 'Tuesday 9:30 AM',
    reason: 'Blood pressure check',
  });
  assert.equal(weekdayNote.period, 'morning');
  assert.equal(weekdayNote.isSundayRequest, false);
  assert.equal(weekdayNote.advisory, null);
});

test('detects appointment weekday and builds precheck summary metadata', () => {
  assert.equal(detectAppointmentWeekday('Next Wed at 9:00 AM'), 'Wednesday');
  assert.equal(detectAppointmentWeekday('Saturday morning'), 'Saturday');
  assert.equal(detectAppointmentWeekday('Early next week'), null);

  const summary = buildAppointmentPrecheckSummary({
    preferredTime: 'Thursday at 11 AM',
    reason: 'ECG and lipid blood test follow-up',
  });
  assert.equal(summary.weekday, 'Thursday');
  assert.equal(summary.triage.period, 'morning');
  assert.equal(summary.detectedServiceCount, 2);
  assert.equal(summary.hasActionableDetails, true);

  const sparse = buildAppointmentPrecheckSummary({
    preferredTime: 'Soon',
    reason: 'General check',
  });
  assert.equal(sparse.weekday, null);
  assert.equal(sparse.detectedServiceCount, 0);
  assert.equal(sparse.hasActionableDetails, false);
});

test('evaluates clinic open days and builds tailored visit preparation checklists', () => {
  assert.equal(isClinicOpenDay('Tuesday 9 AM'), true);
  assert.equal(isClinicOpenDay('Sunday morning'), false);

  const fullChecklist = buildClinicVisitPrepChecklist({
    preferredTime: 'Friday at 10 AM',
    reason: 'Blood pressure review, ECG, and cholesterol blood test',
  });
  assert.equal(fullChecklist.clinicOpen, true);
  assert.equal(fullChecklist.weekday, 'Friday');
  assert.equal(fullChecklist.period, 'morning');
  assert.equal(fullChecklist.preparationItems.length, 4);

  const sundayChecklist = buildClinicVisitPrepChecklist({
    preferredTime: 'Sunday afternoon',
    reason: 'General check',
  });
  assert.equal(sundayChecklist.clinicOpen, false);
  assert.equal(sundayChecklist.preparationItems.length, 1);
});

test('evaluates requested visit time against routine Monday-Saturday clinic hours window', () => {
  const openMorning = evaluateClinicHoursWindow('Wednesday 10:30 AM');
  assert.equal(openMorning.isOpenDay, true);
  assert.equal(openMorning.isWithinClinicHours, true);
  assert.equal(openMorning.parsedHour24, 10);
  assert.equal(openMorning.windowLabel, 'open-hours');
  assert.equal(openMorning.note, null);

  const lateEvening = evaluateClinicHoursWindow('Thursday 20:00');
  assert.equal(lateEvening.isOpenDay, true);
  assert.equal(lateEvening.isWithinClinicHours, false);
  assert.equal(lateEvening.parsedHour24, 20);
  assert.equal(lateEvening.windowLabel, 'outside-hours');
  assert.ok(lateEvening.note);

  const sunday = evaluateClinicHoursWindow('Sunday 11:00 AM');
  assert.equal(sunday.isOpenDay, false);
  assert.equal(sunday.isWithinClinicHours, false);
  assert.equal(sunday.windowLabel, 'closed-sunday');

  const unscheduled = evaluateClinicHoursWindow('Next week morning');
  assert.equal(unscheduled.windowLabel, 'unscheduled');
  assert.equal(unscheduled.parsedHour24, null);
});

test('recommends intake callback windows from clinic hours and requested services', () => {
  const closedDay = recommendClinicCallbackWindow({
    preferredTime: 'Sunday 10:00 AM',
    reason: 'General consultation',
  });
  assert.equal(closedDay.priorityTier, 'next-open-morning');
  assert.equal(closedDay.requiresNextOpenDayReschedule, true);

  const multiService = recommendClinicCallbackWindow({
    preferredTime: 'Tuesday 11:00 AM',
    reason: 'Need neurology consultation and EEG laboratory check',
  });
  assert.equal(multiService.priorityTier, 'priority-specialist-review');
  assert.equal(multiService.requiresNextOpenDayReschedule, false);
  assert.ok(multiService.mentionedServiceCount >= 2);

  const standard = recommendClinicCallbackWindow({
    preferredTime: 'Wednesday 2:00 PM',
    reason: 'Routine follow-up review',
  });
  assert.equal(standard.priorityTier, 'standard-same-day');
  assert.equal(standard.requiresNextOpenDayReschedule, false);
});

test('scores appointment intake readiness and recommends dispatch channel', () => {
  const full = evaluateAppointmentIntakeReadiness({
    name: 'Adaeze Okafor',
    phone: '+234 803 123 4567',
    email: 'adaeze@example.com',
    reason: 'Cardiology consultation and ECG',
    preferredTime: 'Thursday 10:00 AM',
  });
  assert.equal(full.readinessScore, 100);
  assert.equal(full.isReadyForDispatch, true);
  assert.equal(full.recommendedChannel, 'whatsapp-and-email');
  assert.deepEqual(full.missingFields, []);

  const whatsappOnly = evaluateAppointmentIntakeReadiness({
    name: 'Tunde Bello',
    phone: '0803 123 4567',
    reason: 'Blood pressure check',
  });
  assert.equal(whatsappOnly.isReadyForDispatch, true);
  assert.equal(whatsappOnly.recommendedChannel, 'whatsapp-only');

  const incomplete = evaluateAppointmentIntakeReadiness({ name: 'A' });
  assert.equal(incomplete.isReadyForDispatch, false);
  assert.equal(incomplete.recommendedChannel, 'incomplete');
  assert.ok(incomplete.missingFields.includes('phone'));
});
