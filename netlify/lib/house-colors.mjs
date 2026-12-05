import { getStore } from '@netlify/blobs';

export const jobs = () => getStore({ name: 'house-colors-pilot', consistency: 'strong' });
export const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

export function pilotEnabled(request) {
  return Boolean(process.env.HOUSE_COLORS_WORKER_SECRET && process.env.OPENAI_API_KEY &&
    new URL(request.url).origin === process.env.HOUSE_COLORS_PILOT_ORIGIN);
}

export const emailEnabled = () => Boolean(process.env.RESEND_API_KEY && process.env.HOUSE_COLORS_FROM);

// Color names and RGB values from the pinned Sherwin-Williams ColorSnap workbook.
export const traditionalPalettes = {
  warmNeutral: [
    ['SW7036', 'Accessible Beige', '#D1C7B8'], ['SW7035', 'Aesthetic White', '#E3DDD3'],
    ['SW7048', 'Urbane Bronze', '#54504A']
  ],
  sage: [
    ['SW6206', 'Oyster Bay', '#AEB3A9'], ['SW7008', 'Alabaster', '#EDEAE0'],
    ['SW2801', 'Rookwood Dark Red', '#4B2929']
  ],
  slateBlue: [
    ['SW6236', 'Grays Harbor', '#596368'], ['SW7551', 'Greek Villa', '#F0ECE2'],
    ['SW6258', 'Tricorn Black', '#2F2F30']
  ],
  heritageStone: [
    ['SW2827', 'Colonial Revival Stone', '#A7947C'], ['SW2833', 'Roycroft Vellum', '#E8D9BD'],
    ['SW2838', 'Polished Mahogany', '#432722']
  ],
  warmWhite: [
    ['SW7008', 'Alabaster', '#EDEAE0'], ['SW2822', 'Downing Sand', '#CBBCA5'],
    ['SW2848', 'Roycroft Pewter', '#616564']
  ]
};

const surfaces = [
  { role: 'Body', surfaces: 'Painted siding and paintable garage doors',
    instructions: 'Include downspouts in the adjacent body color. Preserve garage door glazing.' },
  { role: 'Trim', surfaces: 'Painted trim',
    instructions: 'Include fascia, gutters, casings, corner boards, soffits and other existing painted trim. Preserve vinyl and factory finishes.' },
  { role: 'Accent', surfaces: 'Paintable front door and existing paintable shutters',
    instructions: 'Apply only where visible and clearly paintable. Preserve uncertain finishes.' }
];

export function paintAssignments(palette) {
  if (!Object.hasOwn(traditionalPalettes, palette)) throw new Error('Palette selection was invalid');
  return traditionalPalettes[palette].map(([number, name, hex], index) => ({
    ...surfaces[index], number, name, hex
  }));
}
