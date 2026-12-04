import { getStore } from '@netlify/blobs';

export const jobs = () => getStore({ name: 'house-colors-pilot', consistency: 'strong' });
export const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

export function pilotEnabled(request) {
  return Boolean(process.env.HOUSE_COLORS_WORKER_SECRET && process.env.OPENAI_API_KEY &&
    new URL(request.url).origin === process.env.HOUSE_COLORS_PILOT_ORIGIN);
}

export const emailEnabled = () => Boolean(process.env.RESEND_API_KEY && process.env.HOUSE_COLORS_FROM);

// Sherwin-Williams ColorSnap workbook, SW-XCL-SHERWIN-WILLIAMS-COLORC, 2019-03-13.
export const traditional = [
  { role: 'Body', number: 'SW7036', name: 'Accessible Beige', hex: '#D1C7B8',
    surfaces: 'Painted siding and paintable garage doors', instructions: 'Include downspouts in the adjacent body color. Preserve garage door glazing.' },
  { role: 'Trim', number: 'SW7035', name: 'Aesthetic White', hex: '#E3DDD3',
    surfaces: 'Painted trim', instructions: 'Include fascia, gutters, casings, corner boards, soffits and other existing painted trim. Preserve vinyl and factory finishes.' },
  { role: 'Accent', number: 'SW7048', name: 'Urbane Bronze', hex: '#54504A',
    surfaces: 'Paintable front door and existing paintable shutters', instructions: 'Apply only where visible and clearly paintable. Preserve uncertain finishes.' }
];
