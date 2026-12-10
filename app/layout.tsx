import type { Metadata } from 'next';
import './globals.css';
import { buildClinicStructuredData, serializeJsonLd } from '@/lib/clinic-schema';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
let metadataBase: URL | undefined;
try {
  metadataBase = siteUrl ? new URL(siteUrl) : undefined;
} catch {
  metadataBase = undefined;
}

export const metadata: Metadata = {
  ...(metadataBase ? { metadataBase } : {}),
  title: 'Oluwarotimi Specialist Clinic | Heart & Diagnostic Care in Akure',
  description: 'Thoughtful cardiology consultations, diagnostic testing and clear appointment guidance from Oluwarotimi Specialist Clinic in Akure, Ondo State.',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: [{ url: '/apple-icon.png', type: 'image/png', sizes: '180x180' }],
  },
  openGraph: {
    title: 'Oluwarotimi Specialist Clinic',
    description: 'Heart-focused care and diagnostic support in Akure, Ondo State.',
    type: 'website',
    images: [{ url: '/olumaro-clinic-logo.jpg', alt: 'Oluwarotimi Specialist Clinic & Diagnostic Centre logo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Oluwarotimi Specialist Clinic',
    description: 'Heart-focused care and diagnostic support in Akure, Ondo State.',
    images: ['/olumaro-clinic-logo.jpg'],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const clinicJsonLd = serializeJsonLd(buildClinicStructuredData(siteUrl));
  return (
    <html lang="en">
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: clinicJsonLd }} />
        {children}
      </body>
    </html>
  );
}
