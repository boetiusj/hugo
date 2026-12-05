import { timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { emailEnabled, jobs, pilotEnabled, validId } from '../lib/house-colors.mjs';
import { crestwoodPDF } from '../lib/house-colors-pdf.mjs';

const recipient = 'admin@crestwoodpainting.com';
const leaseMs = 8 * 60_000;
const sketchPrompt = 'Make one architectural watercolor reference sketch from this exterior photo. Use soft translucent washes, restrained ink outlines and subtle paper texture. Preserve existing colors, viewpoint, proportions, roof, doors, windows, trim, gutters and downspouts. Keep the surrounding landscaping and site features. Preserve the full house and do not invent hidden details. No labels, text, borders or swatches.';

function renderingPrompt(assignments) {
  const colors = assignments.map(({ role, name, hex, surfaces, instructions }) =>
    role + ': ' + name + ' (' + hex + ') on ' + surfaces + '. ' + instructions);
  return [
    'Create one Traditional exterior color rendering by recoloring this reference sketch in place.',
    'Keep its crop, composition, architectural details, sunlight, shadows and watercolor texture.',
    'Recolor only visibly paintable surfaces as specified. Leave the roof, unpainted masonry, glazing, site features and landscaping intact.',
    ...colors,
    'Use solid paint color targets adjusted for natural lighting. Do not add text, labels, swatches, split panels or other graphics.'
  ].join('\n');
}

async function editImage(source, size, prompt, type = 'image/jpeg') {
  const data = new FormData();
  data.set('model', 'gpt-image-2.6-flare');
  data.set('image', new Blob([source], { type }), 'house.' + type.split('/')[1]);
  data.set('prompt', prompt);
  data.set('size', size);
  data.set('quality', 'medium');
  data.set('output_format', 'jpeg');
  const response = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST', headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: data, signal: AbortSignal.timeout(180_000)
  });
  if (!response.ok) {
    const error = new Error('Image service returned ' + response.status);
    error.imageServiceStatus = response.status;
    const details = await response.json().catch(() => null);
    const code = details?.error?.code;
    if (typeof code === 'string' && /^[a-z_]{1,64}$/.test(code)) error.imageServiceCode = code;
    throw error;
  }
  const result = (await response.json()).data?.[0]?.b64_json;
  if (!result) throw new Error('Image service did not return an image');
  const output = Buffer.from(result, 'base64');
  const { format } = await sharp(output).metadata();
  if (format !== 'jpeg') throw new Error('Image service did not return a JPEG');
  return output;
}

async function emailPDF(id, pdf) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + process.env.RESEND_API_KEY,
      'content-type': 'application/json',
      'idempotency-key': 'crestwood-house-colors/' + id
    },
    body: JSON.stringify({
      from: process.env.HOUSE_COLORS_FROM,
      to: [recipient],
      subject: 'Crestwood Painting | Traditional color preview',
      text: 'A Traditional color preview is attached for pilot review. Job ' + id,
      attachments: [{ filename: 'Crestwood-Color-Ideas.pdf', content: Buffer.from(pdf).toString('base64') }]
    }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!result.ok) throw new Error('Mail service returned ' + result.status);
  const { id: messageId } = await result.json();
  if (!messageId) throw new Error('Mail service did not return a message ID');
  return messageId;
}

export function workerHandler({ store = jobs, edit = editImage, send = emailPDF } = {}) {
  return async request => {
    if (request.method !== 'POST' || !pilotEnabled(request)) return;
    const auth = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from('Bearer ' + process.env.HOUSE_COLORS_WORKER_SECRET);
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return;

    const { id } = await request.json();
    if (!validId(id)) return;

    const blobs = store();
    const key = id + '/job.json';
    const record = await blobs.getWithMetadata(key, { type: 'json' });
    if (!record || record.data.status === 'sent' || record.data.leaseUntil > Date.now()) return;
    const canEmail = emailEnabled();
    if (record.data.status === 'pdf_ready' && !canEmail) return;
    const job = { ...record.data, status: 'processing', leaseUntil: Date.now() + leaseMs };
    delete job.failedStage;
    delete job.imageServiceStatus;
    delete job.imageServiceCode;
    const claim = await blobs.setJSON(key, job, { onlyIfMatch: record.etag });
    if (!claim.modified) return;

    const read = async name => {
      const data = await blobs.get(id + '/' + name, { type: 'arrayBuffer' });
      return data && Buffer.from(data);
    };
    let stage = 'reference sketch';
    try {
      let pdf = await read('crestwood-color-ideas.pdf');
      if (!pdf) {
        let reference = await read('reference-sketch.jpg');
        if (!reference) {
          const original = await read(job.photo ? 'photo-original' : 'photo.jpg');
          const image = sharp(original, { limitInputPixels: 50_000_000 });
          const rotation = job.photo?.rotation ?? 0;
          const { autoOrient: dimensions, orientation } = await image.metadata();
          // Apply orientation at full resolution with lossless encoding.
          const needsOrientation = rotation > 0 || orientation > 1;
          const source = needsOrientation
            ? await image.autoOrient().rotate(rotation * 90).png().toBuffer()
            : original;
          const type = needsOrientation ? 'image/png' : job.photo?.type ?? 'image/jpeg';
          const landscape = rotation % 2 ? dimensions.height >= dimensions.width : dimensions.width >= dimensions.height;
          reference = await edit(source, landscape ? '1536x1024' : '1024x1536', sketchPrompt, type);
          await blobs.set(id + '/reference-sketch.jpg', reference);
        }
        stage = 'Traditional rendering';
        let rendering = await read('traditional.jpg');
        if (!rendering) {
          const { width, height } = await sharp(reference).metadata();
          rendering = await edit(reference, width >= height ? '1536x1024' : '1024x1536', renderingPrompt(job.assignments));
          await blobs.set(id + '/traditional.jpg', rendering);
        }
        stage = 'PDF composition';
        pdf = await crestwoodPDF(job, rendering);
        await blobs.set(id + '/crestwood-color-ideas.pdf', pdf);
      }
      if (!canEmail) {
        await blobs.setJSON(key, { ...job, status: 'pdf_ready', leaseUntil: 0 });
        console.info('House colors PDF ready', { id });
        return;
      }
      stage = 'pilot email';
      const messageId = await send(id, pdf);
      await blobs.setJSON(key, { ...job, status: 'sent', leaseUntil: 0, messageId, sentAt: new Date().toISOString() });
    } catch (error) {
      await blobs.setJSON(key, {
        ...job, status: 'failed', leaseUntil: 0, failedStage: stage,
        imageServiceStatus: error.imageServiceStatus, imageServiceCode: error.imageServiceCode
      });
      console.error('House colors job failed', { id, stage, message: error.message });
      throw error;
    }
  };
}

export default workerHandler();
