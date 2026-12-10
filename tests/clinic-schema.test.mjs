import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClinicStructuredData, serializeJsonLd } from '../lib/clinic-schema.ts';
import { clinic } from '../lib/clinic.ts';

test('buildClinicStructuredData returns verified MedicalClinic schema fields', () => {
  const schema = buildClinicStructuredData();
  assert.equal(schema['@context'], 'https://schema.org');
  assert.equal(schema['@type'], 'MedicalClinic');
  assert.equal(schema.name, clinic.name);
  assert.equal(schema.alternateName, clinic.shortName);
  assert.equal(schema.telephone, clinic.phone);
  assert.equal(schema.email, clinic.email);
  assert.equal(schema.medicalSpecialty, 'Cardiology');
  assert.equal(schema.address.addressLocality, 'Akure');
  assert.equal(schema.address.addressRegion, 'Ondo State');
  assert.equal(schema.address.addressCountry, 'NG');
  assert.deepEqual(schema.geo, {
    '@type': 'GeoCoordinates',
    latitude: clinic.coordinates.latitude,
    longitude: clinic.coordinates.longitude,
  });
  assert.equal(schema.openingHoursSpecification[0].opens, '08:00');
  assert.equal(schema.openingHoursSpecification[0].dayOfWeek.length, 6);
  assert.equal(schema.availableService.length, 6);
  assert.equal(schema.physician.name, 'Folorunso Timothy Oluwarotimi');
  assert.equal(schema.url, undefined);
});

test('buildClinicStructuredData includes valid HTTP(S) siteUrl and rejects unsafe or invalid URLs', () => {
  const withValidHttps = buildClinicStructuredData('  https://oluwarotimiclinic.com/  ');
  assert.equal(withValidHttps.url, 'https://oluwarotimiclinic.com');

  const withSubpath = buildClinicStructuredData('https://example.com/clinic/');
  assert.equal(withSubpath.url, 'https://example.com/clinic');

  assert.equal(buildClinicStructuredData('').url, undefined);
  assert.equal(buildClinicStructuredData('not-a-url').url, undefined);
  assert.equal(buildClinicStructuredData('javascript:alert(1)').url, undefined);
});

test('serializeJsonLd escapes script-breaking characters while preserving valid JSON', () => {
  const serialized = serializeJsonLd({
    note: '</script><script>alert("xss")</script>&test\u2028\u2029',
  });
  assert.equal(serialized.includes('</script>'), false);
  assert.equal(serialized.includes('<'), false);
  assert.equal(serialized.includes('>'), false);
  assert.equal(serialized.includes('&'), false);
  assert.deepEqual(JSON.parse(serialized), {
    note: '</script><script>alert("xss")</script>&test\u2028\u2029',
  });
});
