import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { jobs, pilotEnabled, traditional, validId } from '../lib/house-colors.mjs';

const maxPhotoBytes = 10_000_000;
const partSize = 4_000_000;
const photoFormats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const response = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export function submitHandler({ store = jobs, dispatch = fetch } = {}) {
  return async request => {
    if (!pilotEnabled(request)) return response(503, { error: 'The house colors pilot is currently unavailable.' });
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const id = url.searchParams.get('id');
      if (!validId(id)) return response(400, { error: 'Enter a valid request ID.' });
      const job = await store().get(id + '/job.json', { type: 'json' });
      if (!job) return response(404, { error: 'Request not found.' });
      return response(200, {
        status: job.status, failedStage: job.failedStage,
        imageServiceStatus: job.imageServiceStatus, imageServiceCode: job.imageServiceCode
      });
    }
    if (request.method !== 'POST') return response(405, { error: 'Use POST to submit.' });
    if (request.headers.get('origin') !== url.origin) {
      return response(403, { error: 'Open the pilot page to submit.' });
    }

    let fields;
    try {
      fields = await request.formData();
    } catch {
      return response(400, { error: 'The submission could not be read.' });
    }

    const read = key => String(fields.get(key) ?? '').trim().replace(/\s+/g, ' ');
    const id = read('id');
    const photo = fields.get('photo');
    if (!validId(id) || !(photo instanceof Blob) || !Object.hasOwn(photoFormats, photo.type) ||
        !photo.size || photo.size > partSize) {
      return response(400, { error: 'Choose a JPEG, PNG, or WebP house photo up to 10 MB.' });
    }

    try {
      const blobs = store();
      const bytes = Buffer.from(await photo.arrayBuffer());
      if (fields.has('part')) {
        const part = read('part');
        if (!/^[01]$/.test(part) || bytes.length !== partSize) {
          return response(400, { error: 'This photo upload could not be read.' });
        }
        await blobs.set(id + '/upload-' + part, bytes, { onlyIfNew: true });
        return response(200, { id });
      }

      const name = read('name');
      const address = read('address');
      const email = read('email');
      const rotation = read('rotation') || '0';
      const parts = read('parts') || '0';
      if (!name || name.length > 120 || !address || address.length > 250 ||
          email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
          !/^[0-3]$/.test(rotation) || !/^[0-2]$/.test(parts) ||
          Number(parts) * partSize + bytes.length > maxPhotoBytes) {
        return response(400, { error: 'Check the contact details and select a house photo up to 10 MB.' });
      }

      const partKeys = Array.from({ length: Number(parts) }, (_, index) => id + '/upload-' + index);
      const chunks = await Promise.all(partKeys.map(key => blobs.get(key, { type: 'arrayBuffer' })));
      if (chunks.some(chunk => chunk?.byteLength !== partSize)) {
        return response(400, { error: 'The photo upload is incomplete. Please try Submit again.' });
      }
      const original = Buffer.concat([...chunks.map(chunk => Buffer.from(chunk)), bytes]);
      try {
        const { format, pages } = await sharp(original, { limitInputPixels: 50_000_000 }).metadata();
        if (format !== photoFormats[photo.type] || pages > 1) throw new Error('Invalid photo format');
      } catch {
        return response(400, { error: 'This photo could not be opened. Try another image.' });
      }

      const lead = { name, address, email };
      const inputHash = createHash('sha256').update(JSON.stringify({ lead, rotation, type: photo.type }))
        .update(original).digest('hex');
      const key = id + '/job.json';
      const created = await blobs.setJSON(key, {
        id, status: 'queued', created: new Date().toISOString(), inputHash,
        lead, photo: { type: photo.type, rotation: Number(rotation) }, option: 'Traditional', assignments: traditional
      }, { onlyIfNew: true });
      if (!created.modified) {
        const existing = await blobs.get(key, { type: 'json' });
        if (existing?.inputHash !== inputHash) {
          return response(409, { error: 'The request changed. Reopen the form and try again.' });
        }
      }
      await blobs.set(id + '/photo-original', original, { onlyIfNew: true });

      const queued = await dispatch(new URL('/.netlify/functions/house-colors-worker-background', request.url), {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + process.env.HOUSE_COLORS_WORKER_SECRET,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ id }),
        signal: AbortSignal.timeout(8000)
      });
      if (queued.status !== 202) throw new Error('Background invocation was rejected');
      await Promise.allSettled(partKeys.map(key => blobs.delete(key)));
      return response(202, { id });
    } catch {
      return response(503, { error: 'We could not queue your request. Please try Submit again.' });
    }
  };
}

export default submitHandler();
