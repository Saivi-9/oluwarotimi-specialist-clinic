import { clinic } from './clinic.ts';

export type AppointmentDetails = {
  name: string;
  phone: string;
  email: string;
  reason: string;
  preferredTime: string;
};

export type AppointmentConfirmationSummary = {
  visitorName: string;
  maskedPhone: string;
  hasEmail: boolean;
  preferredTime: string;
  reasonSummary: string;
};

export type AppointmentContactLinks = {
  whatsappUrl: string;
  mailtoUrl: string;
  clinicTelHref: string;
  visitorTelHref: string | null;
};

export type PreferredTimePeriod = 'morning' | 'afternoon' | 'evening' | 'unspecified';

export type AppointmentTriageNote = {
  period: PreferredTimePeriod;
  isSundayRequest: boolean;
  mentionedServices: string[];
  advisory: string | null;
};

export type AppointmentPrecheckSummary = {
  triage: AppointmentTriageNote;
  weekday: string | null;
  detectedServiceCount: number;
  hasActionableDetails: boolean;
};

export type AppointmentPrepChecklist = {
  clinicOpen: boolean;
  weekday: string | null;
  period: PreferredTimePeriod;
  preparationItems: string[];
};

export type ClinicHoursStatus = {
  isOpenDay: boolean;
  isWithinClinicHours: boolean;
  parsedHour24: number | null;
  windowLabel: 'open-hours' | 'outside-hours' | 'closed-sunday' | 'unscheduled';
  note: string | null;
};

export type ClinicCallbackRecommendation = {
  priorityTier: 'priority-specialist-review' | 'next-open-morning' | 'standard-same-day';
  recommendedCallbackWindow: string;
  requiresNextOpenDayReschedule: boolean;
  mentionedServiceCount: number;
};

export type AppointmentIntakeReadiness = {
  readinessScore: number;
  missingFields: Array<keyof AppointmentDetails>;
  isReadyForDispatch: boolean;
  recommendedChannel: 'whatsapp-and-email' | 'whatsapp-only' | 'incomplete';
};

export type AppointmentIntakeRecord = {
  details: AppointmentDetails;
  summary: AppointmentConfirmationSummary;
  links: AppointmentContactLinks;
  e164Phone: string | null;
};

const SINGLE_LINE_CONTROL_CHARS = /[\x00-\x1F\x7F]/;
const MULTILINE_DISALLOWED_CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

export function validateAppointment(input: unknown): { ok: true; details: AppointmentDetails } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Please check your visit details.' };
  const values = input as Record<string, unknown>;
  const text = (key: string) => typeof values[key] === 'string' ? values[key].trim().replace(/[ \t]+/g, ' ') : '';
  const multilineText = (key: string) => typeof values[key] === 'string'
    ? values[key].replace(/\r\n?/g, '\n').trim().replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n')
    : '';
  const details = {
    name: text('name'),
    phone: text('phone'),
    email: text('email').toLowerCase(),
    reason: multilineText('reason'),
    preferredTime: text('preferredTime'),
  };
  if (details.name.length < 2 || details.name.length > 100 || SINGLE_LINE_CONTROL_CHARS.test(details.name)) return { ok: false, error: 'Enter your name (2–100 characters).' };
  const digits = details.phone.replace(/\D/g, '');
  const plusCount = (details.phone.match(/\+/g) || []).length;
  const validPlusPlacement = plusCount === 0 || (plusCount === 1 && details.phone.startsWith('+'));
  let parenDepth = 0;
  let balancedParens = !details.phone.includes('()');
  for (const ch of details.phone) {
    if (ch === '(') {
      parenDepth++;
      if (parenDepth > 1) {
        balancedParens = false;
        break;
      }
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) {
        balancedParens = false;
        break;
      }
    }
  }
  if (parenDepth !== 0) balancedParens = false;
  const hasRepeatedSeparators = /--|\.\./.test(details.phone);
  const hasBoundarySeparators = /^[.-]|^\+[.-]|[.-]$/.test(details.phone);
  const hasDigitlessParens = /\([^)\d]*\)/.test(details.phone);
  if (!/^[+\d() .-]+$/.test(details.phone) || !validPlusPlacement || !balancedParens || hasRepeatedSeparators || hasBoundarySeparators || hasDigitlessParens || digits.length < 7 || digits.length > 15 || details.phone.length > 30) return { ok: false, error: 'Enter a valid contact number with 7–15 digits.' };
  const [emailLocal = '', emailDomain = ''] = details.email.split('@');
  const domainLabels = emailDomain ? emailDomain.split('.') : [];
  const tldLabel = domainLabels[domainLabels.length - 1] ?? '';
  const hasInvalidDomainLabel = details.email
    ? domainLabels.some((label) => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) || tldLabel.length < 2 || !/[a-z]/i.test(tldLabel)
    : false;
  if (details.email && (details.email.length > 254 || emailLocal.length > 64 || details.email.includes('..') || details.email.endsWith('.') || emailLocal.endsWith('.') || hasInvalidDomainLabel || SINGLE_LINE_CONTROL_CHARS.test(details.email) || !/^[^\s@.][^\s@]*@[^\s@.][^\s@]*\.[^\s@.]+$/.test(details.email))) return { ok: false, error: 'Check your email address, or leave it blank.' };
  if (details.reason.length < 3 || details.reason.length > 500 || MULTILINE_DISALLOWED_CONTROL_CHARS.test(details.reason)) return { ok: false, error: 'Add a brief reason for your visit (3–500 characters).' };
  if (details.preferredTime.length < 3 || details.preferredTime.length > 120 || SINGLE_LINE_CONTROL_CHARS.test(details.preferredTime)) return { ok: false, error: 'Add your preferred day and time (3–120 characters).' };
  return { ok: true, details };
}

export function formatAppointmentWhatsAppMessage(details: AppointmentDetails): string {
  return [
    'Hello Oluwarotimi Specialist Clinic, I would like to request a routine visit (not yet confirmed):',
    `Name: ${details.name}`,
    `Phone: ${details.phone}`,
    ...(details.email ? [`Email: ${details.email}`] : []),
    `Preferred day/time: ${details.preferredTime}`,
    `Reason: ${details.reason}`,
  ].join('\n');
}

export function buildAppointmentWhatsAppUrl(
  details: AppointmentDetails,
  baseUrl = 'https://wa.me/2348034106928',
): string {
  const url = new URL(baseUrl);
  url.searchParams.set('text', formatAppointmentWhatsAppMessage(details));
  return url.toString();
}

export function formatAppointmentEmailBody(details: AppointmentDetails): string {
  return [
    'Routine website visit request — not a confirmed appointment.',
    'Please contact the visitor to confirm a suitable time.',
    '',
    `Name: ${details.name}`,
    `Phone: ${details.phone}`,
    `Email: ${details.email || 'Not provided'}`,
    `Preferred day/time (Akure, WAT): ${details.preferredTime}`,
    '',
    'Reason for visiting (provided by visitor):',
    details.reason,
  ].join('\n');
}

export function maskPhoneForDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '***';
  const prefix = phone.trim().startsWith('+') ? `+${digits.slice(0, 3)}` : digits.slice(0, 3);
  const suffix = digits.slice(-4);
  return `${prefix} •••• ${suffix}`;
}

export function hasOptionalEmail(details: AppointmentDetails): boolean {
  return details.email.trim().length > 0;
}

export function summarizeVisitReason(reason: string, maxLength = 80): string {
  const singleLine = reason.replace(/\s+/g, ' ').trim();
  const limit = Math.max(10, Math.floor(maxLength));
  if (singleLine.length <= limit) return singleLine;
  return `${singleLine.slice(0, limit - 1).trimEnd()}…`;
}

/** Build a redacted confirmation summary safe for status banners and UI acknowledgments. */
export function buildAppointmentConfirmationSummary(
  details: AppointmentDetails,
  maxReasonLength = 80,
): AppointmentConfirmationSummary {
  return {
    visitorName: details.name,
    maskedPhone: maskPhoneForDisplay(details.phone),
    hasEmail: hasOptionalEmail(details),
    preferredTime: details.preferredTime,
    reasonSummary: summarizeVisitReason(details.reason, maxReasonLength),
  };
}

/** Build a pre-filled mailto: URL using the same canonical plain-text body as server delivery. */
export function buildAppointmentMailtoUrl(
  details: AppointmentDetails,
  recipient: string = clinic.email,
  subject = 'Routine clinic visit request',
): string {
  const params = new URLSearchParams({
    subject,
    body: formatAppointmentEmailBody(details),
  });
  return `mailto:${recipient}?${params.toString().replace(/\+/g, '%20')}`;
}

/** Normalize a phone number into a dialable RFC 3966 tel: URI, or null if fewer than 7 digits. */
export function formatPhoneForTelHref(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  const prefix = trimmed.startsWith('+') ? '+' : '';
  return `tel:${prefix}${digits}`;
}

/** Build consistent WhatsApp, mailto, and telephone fallback links for a validated visit request. */
export function buildAppointmentContactLinks(
  details: AppointmentDetails,
  options?: {
    whatsappBaseUrl?: string;
    emailRecipient?: string;
    emailSubject?: string;
    clinicTelephone?: string;
  },
): AppointmentContactLinks {
  return {
    whatsappUrl: buildAppointmentWhatsAppUrl(details, options?.whatsappBaseUrl ?? clinic.whatsapp),
    mailtoUrl: buildAppointmentMailtoUrl(details, options?.emailRecipient, options?.emailSubject),
    clinicTelHref: options?.clinicTelephone ?? clinic.telephone,
    visitorTelHref: formatPhoneForTelHref(details.phone),
  };
}

/** Normalize a Nigerian local number (0[789]XXXXXXXXX) or international number into E.164 format. */
export function normalizeNigerianPhoneToE164(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  if (/^0[789]\d{9}$/.test(digits)) {
    return `+234${digits.slice(1)}`;
  }
  if (/^234[789]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  return null;
}

/** Validate raw visit input and assemble a complete intake record with summary, links, and E.164 phone. */
export function buildAppointmentIntakeRecord(
  input: unknown,
  options?: {
    maxReasonLength?: number;
    whatsappBaseUrl?: string;
    emailRecipient?: string;
    emailSubject?: string;
    clinicTelephone?: string;
  },
): { ok: true; record: AppointmentIntakeRecord } | { ok: false; error: string } {
  const validated = validateAppointment(input);
  if (!validated.ok) return validated;
  return {
    ok: true,
    record: {
      details: validated.details,
      summary: buildAppointmentConfirmationSummary(validated.details, options?.maxReasonLength),
      links: buildAppointmentContactLinks(validated.details, options),
      e164Phone: normalizeNigerianPhoneToE164(validated.details.phone),
    },
  };
}

/** Classify a visitor's free-text preferred time into a clinic shift period for triage. */
export function classifyPreferredTimePeriod(preferredTime: string): PreferredTimePeriod {
  const normalized = preferredTime.trim().toLowerCase();
  if (!normalized) return 'unspecified';

  const meridiemMatch = normalized.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/);
  if (meridiemMatch) {
    let hour = Number(meridiemMatch[1]);
    const meridiem = meridiemMatch[3];
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    if (hour < 12) return 'morning';
    if (hour < 17) return 'afternoon';
    return 'evening';
  }

  const twentyFourMatch = normalized.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (twentyFourMatch) {
    const hour = Number(twentyFourMatch[1]);
    if (hour < 12) return 'morning';
    if (hour < 17) return 'afternoon';
    return 'evening';
  }

  if (/\bmorning\b/.test(normalized)) return 'morning';
  if (/\b(afternoon|midday|noon)\b/.test(normalized)) return 'afternoon';
  if (/\b(evening|night)\b/.test(normalized)) return 'evening';
  return 'unspecified';
}

/** Build a redacted plain-text acknowledgment receipt safe for clipboard copy or UI summaries. */
export function buildAppointmentPlainTextReceipt(record: AppointmentIntakeRecord): string {
  const period = classifyPreferredTimePeriod(record.summary.preferredTime);
  const periodSuffix = period === 'unspecified' ? '' : ` (${period})`;
  return [
    'Oluwarotimi Specialist Clinic — Visit Request Summary (Unconfirmed)',
    `Visitor: ${record.summary.visitorName}`,
    `Contact: ${record.summary.maskedPhone}`,
    `Preferred time: ${record.summary.preferredTime}${periodSuffix}`,
    `Reason: ${record.summary.reasonSummary}`,
    'Status: Pending clinic confirmation.',
  ].join('\n');
}

const CLINIC_SERVICE_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'Cardiology consultation', pattern: /\b(consult(?:ation)?|cardiolog(?:ist|y)|review|check[\s-]?up)\b/i },
  { label: 'Blood pressure & risk assessment', pattern: /\b(blood\s*pressure|bp|hypertension|risk\s*assessment)\b/i },
  { label: 'ECG', pattern: /\b(ecg|ekg|electrocardiogram)\b/i },
  { label: 'Echocardiogram', pattern: /\b(echo(?:cardiogram|cardiography)?)\b/i },
  { label: 'Holter monitoring', pattern: /\bholter\b/i },
  { label: 'Laboratory testing', pattern: /\b(lab(?:oratory)?|blood\s*test|lipid|cholesterol)\b/i },
];

/** Detect whether a free-text preferred time asks for Sunday when routine consultations are closed. */
export function isSundayPreferredTime(preferredTime: string): boolean {
  const normalized = preferredTime.trim().toLowerCase();
  if (!normalized) return false;
  return /\b(sunday|sun)\b/.test(normalized);
}

/** Identify clinic services or investigations mentioned in a visitor's reason text. */
export function detectRequestedClinicServices(reason: string): string[] {
  const normalized = reason.trim();
  if (!normalized) return [];
  return CLINIC_SERVICE_PATTERNS
    .filter(({ pattern }) => pattern.test(normalized))
    .map(({ label }) => label);
}

/** Derive non-diagnostic intake triage metadata and schedule advisories from visit details. */
export function buildAppointmentTriageNote(
  details: Pick<AppointmentDetails, 'preferredTime' | 'reason'>,
): AppointmentTriageNote {
  const period = classifyPreferredTimePeriod(details.preferredTime);
  const isSundayRequest = isSundayPreferredTime(details.preferredTime);
  return {
    period,
    isSundayRequest,
    mentionedServices: detectRequestedClinicServices(details.reason),
    advisory: isSundayRequest
      ? 'No routine Sunday consultations; the clinic opens Monday–Saturday from 8:00 AM.'
      : null,
  };
}

const WEEKDAY_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'Monday', pattern: /\b(monday|mon)\b/i },
  { label: 'Tuesday', pattern: /\b(tuesday|tue(?:s)?)\b/i },
  { label: 'Wednesday', pattern: /\b(wednesday|wed)\b/i },
  { label: 'Thursday', pattern: /\b(thursday|thu(?:rs)?)\b/i },
  { label: 'Friday', pattern: /\b(friday|fri)\b/i },
  { label: 'Saturday', pattern: /\b(saturday|sat)\b/i },
  { label: 'Sunday', pattern: /\b(sunday|sun)\b/i },
];

/** Detect the first explicit weekday mentioned in a free-text preferred visit time. */
export function detectAppointmentWeekday(preferredTime: string): string | null {
  const normalized = preferredTime.trim();
  if (!normalized) return null;
  for (const { label, pattern } of WEEKDAY_PATTERNS) {
    if (pattern.test(normalized)) return label;
  }
  return null;
}

/** Combine schedule triage, weekday extraction, and service detection for intake preview UI. */
export function buildAppointmentPrecheckSummary(
  details: Pick<AppointmentDetails, 'preferredTime' | 'reason'>,
): AppointmentPrecheckSummary {
  const triage = buildAppointmentTriageNote(details);
  const weekday = detectAppointmentWeekday(details.preferredTime);
  const detectedServiceCount = triage.mentionedServices.length;
  const hasActionableDetails =
    triage.period !== 'unspecified' || weekday !== null || detectedServiceCount > 0;
  return {
    triage,
    weekday,
    detectedServiceCount,
    hasActionableDetails,
  };
}

/** Return false when the visitor explicitly requests Sunday (clinic operates Monday-Saturday). */
export function isClinicOpenDay(preferredTime: string): boolean {
  return !isSundayPreferredTime(preferredTime);
}

/** Build practical, non-diagnostic visit preparation reminders tailored to requested clinic services. */
export function buildClinicVisitPrepChecklist(
  details: Pick<AppointmentDetails, 'preferredTime' | 'reason'>,
): AppointmentPrepChecklist {
  const precheck = buildAppointmentPrecheckSummary(details);
  const services = new Set(precheck.triage.mentionedServices);
  const preparationItems: string[] = [
    'Bring a list of your current medications and any recent test results.',
  ];

  if (services.has('Blood pressure & risk assessment') || services.has('Cardiology consultation')) {
    preparationItems.push('Note any recent home blood pressure readings if you track them.');
  }
  if (services.has('ECG') || services.has('Echocardiogram') || services.has('Holter monitoring')) {
    preparationItems.push('Wear comfortable two-piece clothing for chest electrode or ultrasound placement.');
  }
  if (services.has('Laboratory testing')) {
    preparationItems.push('Ask the clinic desk when confirming whether fasting is needed for your blood test.');
  }

  return {
    clinicOpen: !precheck.triage.isSundayRequest,
    weekday: precheck.weekday,
    period: precheck.triage.period,
    preparationItems,
  };
}

function extractRequestedHour24(preferredTime: string): number | null {
  const normalized = preferredTime.trim().toLowerCase();
  if (!normalized) return null;

  const meridiemMatch = normalized.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/);
  if (meridiemMatch) {
    let hour = Number(meridiemMatch[1]);
    const meridiem = meridiemMatch[3];
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    return hour;
  }

  const twentyFourMatch = normalized.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (twentyFourMatch) {
    return Number(twentyFourMatch[1]);
  }
  return null;
}

/** Evaluate whether a requested visit time falls within routine Monday–Saturday (8:00 AM–6:00 PM WAT) clinic hours. */
export function evaluateClinicHoursWindow(preferredTime: string): ClinicHoursStatus {
  const isOpenDay = isClinicOpenDay(preferredTime);
  const parsedHour24 = extractRequestedHour24(preferredTime);

  if (!isOpenDay) {
    return {
      isOpenDay: false,
      isWithinClinicHours: false,
      parsedHour24,
      windowLabel: 'closed-sunday',
      note: 'Routine consultations are closed on Sundays; the clinic operates Monday–Saturday, 8:00 AM–6:00 PM WAT.',
    };
  }

  if (parsedHour24 === null) {
    return {
      isOpenDay: true,
      isWithinClinicHours: true,
      parsedHour24: null,
      windowLabel: 'unscheduled',
      note: null,
    };
  }

  const isWithinClinicHours = parsedHour24 >= 8 && parsedHour24 < 18;
  return {
    isOpenDay: true,
    isWithinClinicHours,
    parsedHour24,
    windowLabel: isWithinClinicHours ? 'open-hours' : 'outside-hours',
    note: isWithinClinicHours
      ? null
      : 'Requested time is outside routine clinic hours (8:00 AM–6:00 PM WAT, Monday–Saturday).',
  };
}

/** Recommend an intake callback SLA window based on clinic hours and mentioned specialist services. */
export function recommendClinicCallbackWindow(
  details: Pick<AppointmentDetails, 'preferredTime' | 'reason'>,
): ClinicCallbackRecommendation {
  const hours = evaluateClinicHoursWindow(details.preferredTime);
  const services = detectRequestedClinicServices(details.reason);

  if (!hours.isOpenDay || !hours.isWithinClinicHours) {
    return {
      priorityTier: 'next-open-morning',
      recommendedCallbackWindow: 'Next open clinic day (Monday–Saturday), 8:00 AM–10:00 AM WAT',
      requiresNextOpenDayReschedule: true,
      mentionedServiceCount: services.length,
    };
  }

  if (services.length >= 2) {
    return {
      priorityTier: 'priority-specialist-review',
      recommendedCallbackWindow: 'Within 2 clinic hours (8:00 AM–6:00 PM WAT) for multi-service coordination',
      requiresNextOpenDayReschedule: false,
      mentionedServiceCount: services.length,
    };
  }

  return {
    priorityTier: 'standard-same-day',
    recommendedCallbackWindow: 'Same clinic day (8:00 AM–6:00 PM WAT)',
    requiresNextOpenDayReschedule: false,
    mentionedServiceCount: services.length,
  };
}

/** Score form completeness and dispatch channel readiness before patient submission. */
export function evaluateAppointmentIntakeReadiness(
  details: Partial<AppointmentDetails>,
): AppointmentIntakeReadiness {
  const missingFields: Array<keyof AppointmentDetails> = [];
  const name = (details.name ?? '').trim();
  const phone = (details.phone ?? '').trim();
  const email = (details.email ?? '').trim();
  const reason = (details.reason ?? '').trim();
  const preferredTime = (details.preferredTime ?? '').trim();

  let score = 0;
  if (name.length >= 2) {
    score += 25;
  } else {
    missingFields.push('name');
  }

  const phoneDigits = phone.replace(/\D/g, '');
  const phoneCheck = validateAppointment({
    name: 'Clinic Visitor',
    phone,
    email: '',
    reason: 'Routine review',
    preferredTime: 'Monday 10:00 AM',
  });
  if (phone && phoneDigits.length >= 7 && phoneCheck.ok) {
    score += 30;
  } else {
    missingFields.push('phone');
  }

  if (reason.length >= 5) {
    score += 25;
  } else {
    missingFields.push('reason');
  }

  if (preferredTime.length >= 3) {
    score += 10;
  } else {
    missingFields.push('preferredTime');
  }

  const emailCheck = email
    ? validateAppointment({
        name: 'Clinic Visitor',
        phone: '+234 803 123 4567',
        email,
        reason: 'Routine review',
        preferredTime: 'Monday 10:00 AM',
      })
    : null;
  const hasValidEmail = Boolean(email && emailCheck?.ok);
  if (hasValidEmail) {
    score += 10;
  }

  const isReadyForDispatch =
    !missingFields.includes('name') &&
    !missingFields.includes('phone') &&
    !missingFields.includes('reason');

  let recommendedChannel: AppointmentIntakeReadiness['recommendedChannel'] = 'incomplete';
  if (isReadyForDispatch) {
    recommendedChannel = hasValidEmail ? 'whatsapp-and-email' : 'whatsapp-only';
  }

  return {
    readinessScore: Math.min(100, score),
    missingFields,
    isReadyForDispatch,
    recommendedChannel,
  };
}
