import { clinic } from './clinic.ts';

export type ClinicStructuredData = {
  '@context': 'https://schema.org';
  '@type': 'MedicalClinic';
  name: string;
  alternateName: string;
  description: string;
  url?: string;
  telephone: string;
  email: string;
  medicalSpecialty: 'Cardiology';
  address: {
    '@type': 'PostalAddress';
    streetAddress: string;
    addressLocality: string;
    addressRegion: string;
    addressCountry: string;
  };
  geo: {
    '@type': 'GeoCoordinates';
    latitude: number;
    longitude: number;
  };
  hasMap: string;
  openingHoursSpecification: Array<{
    '@type': 'OpeningHoursSpecification';
    dayOfWeek: string[];
    opens: string;
  }>;
  availableService: Array<{
    '@type': 'MedicalProcedure' | 'MedicalTest';
    name: string;
  }>;
  physician: {
    '@type': 'Physician';
    name: string;
    jobTitle: string;
    medicalSpecialty: 'Cardiology';
  };
};

const CLINIC_SERVICES: ClinicStructuredData['availableService'] = [
  { '@type': 'MedicalProcedure', name: 'Cardiology consultation' },
  { '@type': 'MedicalProcedure', name: 'Blood pressure & risk assessment' },
  { '@type': 'MedicalTest', name: 'ECG' },
  { '@type': 'MedicalTest', name: 'Echocardiogram' },
  { '@type': 'MedicalTest', name: 'Holter monitoring' },
  { '@type': 'MedicalTest', name: 'Laboratory testing' },
];

function resolveSafeHttpUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

/**
 * Build Schema.org MedicalClinic structured data grounded strictly in verified clinic constants.
 */
export function buildClinicStructuredData(siteUrl?: string): ClinicStructuredData {
  const canonicalUrl = resolveSafeHttpUrl(siteUrl);

  return {
    '@context': 'https://schema.org',
    '@type': 'MedicalClinic',
    name: clinic.name,
    alternateName: clinic.shortName,
    description:
      'Consultant-led cardiology consultations and cardiovascular diagnostic care in Akure, Ondo State.',
    ...(canonicalUrl ? { url: canonicalUrl } : {}),
    telephone: clinic.phone,
    email: clinic.email,
    medicalSpecialty: 'Cardiology',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Promised Land Estate, Alagbaka Extension 2, behind SIB Police Headquarters',
      addressLocality: 'Akure',
      addressRegion: 'Ondo State',
      addressCountry: 'NG',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: clinic.coordinates.latitude,
      longitude: clinic.coordinates.longitude,
    },
    hasMap: clinic.maps,
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        opens: '08:00',
      },
    ],
    availableService: CLINIC_SERVICES,
    physician: {
      '@type': 'Physician',
      name: 'Folorunso Timothy Oluwarotimi',
      jobTitle: 'Consultant Physician & Cardiologist',
      medicalSpecialty: 'Cardiology',
    },
  };
}

/**
 * Serialize JSON-LD safely for inline <script type="application/ld+json"> embedding.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
