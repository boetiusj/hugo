import { timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { emailEnabled, jobs, paintAssignments, pilotEnabled, traditionalPalettes, validId } from '../lib/house-colors.mjs';
import { crestwoodPDF } from '../lib/house-colors-pdf.mjs';

const recipient = 'admin@crestwoodpainting.com';
const leaseMs = 8 * 60_000;
const imageSize = '1536x1152';
const sketchPrompt = 'Make one architectural watercolor reference sketch from this exterior photo. Use soft translucent washes, restrained ink outlines and subtle paper texture. Preserve existing colors, viewpoint, proportions, roof, doors, windows, trim, gutters and downspouts. Keep the surrounding landscaping and site features. Frame the full house in a 4:3 landscape crop. Crop peripheral sky, lawn or background as needed. Preserve the full roofline and facade, and do not stretch the house or invent hidden details. No labels, text, borders or swatches.';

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

async function editImage(source, prompt, type = 'image/jpeg') {
  const data = new FormData();
  data.set('model', 'gpt-image-2.6-flare');
  data.set('image', new Blob([source], { type }), 'house.' + type.split('/')[1]);
  data.set('prompt', prompt);
  data.set('size', imageSize);
  data.set('quality', 'medium');
  data.set('output_format', 'jpeg');
  const response = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST', headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: data, signal: AbortSignal.timeout(180_000)
  });
  await checkOpenAIResponse(response);
  const result = (await response.json()).data?.[0]?.b64_json;
  if (!result) throw new Error('Image service did not return an image');
  const output = Buffer.from(result, 'base64');
  if (!await isLandscapeJPEG(output)) throw new Error('Image service did not return a 4:3 JPEG');
  return output;
}

async function isLandscapeJPEG(image) {
  if (!image) return false;
  const { format, width, height } = await sharp(image).metadata();
  return format === 'jpeg' && width * 3 === height * 4;
}

async function checkOpenAIResponse(response) {
  if (!response.ok) {
    const error = new Error('Image service returned ' + response.status);
    error.imageServiceStatus = response.status;
    const details = await response.json().catch(() => null);
    const code = details?.error?.code;
    if (typeof code === 'string' && /^[a-z_]{1,64}$/.test(code)) error.imageServiceCode = code;
    throw error;
  }
}

async function choosePalette(reference) {
  const options = Object.entries(traditionalPalettes).map(([id, paints]) =>
    id + ' = ' + paints.map(([, name, hex]) => name + ' ' + hex).join(' / ')
  );
  const prompt = [
    'Choose one Traditional exterior paint palette for the house shown.',
    'Each listed palette gives the body, trim, and accent colors in that order.',
    'Use the visible architectural style, scale, roof, masonry and other permanent materials.',
    'Choose a body color that visibly differs from the current paint and reads clearly against permanent materials.',
    'Prefer soft linen trim near white vinyl windows. Pick a coordinated contrast appropriate to the architecture.',
    ...options
  ].join('\n');
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-5-mini',
      store: false,
      reasoning: { effort: 'minimal' },
      max_output_tokens: 256,
      input: [{ role: 'user', content: [
        { type: 'input_text', text: prompt },
        { type: 'input_image', image_url: 'data:image/jpeg;base64,' + reference.toString('base64') }
      ] }],
      text: { format: {
        type: 'json_schema', name: 'traditional_palette', strict: true,
        schema: {
          type: 'object', additionalProperties: false, required: ['palette'],
          properties: { palette: { type: 'string', enum: Object.keys(traditionalPalettes) } }
        }
      } }
    }),
    signal: AbortSignal.timeout(45_000)
  });
  await checkOpenAIResponse(response);
  const result = await response.json();
  const content = result.output?.find(item => item.type === 'message')?.content;
  const text = content?.find(item => item.type === 'output_text')?.text;
  if (!text) throw new Error('Image analysis did not select a palette');
  return JSON.parse(text).palette;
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
        if (!await isLandscapeJPEG(reference)) {
          const original = await read(job.photo ? 'photo-original' : 'photo.jpg');
          const image = sharp(original, { limitInputPixels: 50_000_000 });
          const rotation = job.photo?.rotation ?? 0;
          const { orientation } = await image.metadata();
          // Apply orientation at full resolution with lossless encoding.
          const needsOrientation = rotation > 0 || orientation > 1;
          const source = needsOrientation
            ? await image.autoOrient().rotate(rotation * 90).png().toBuffer()
            : original;
          const type = needsOrientation ? 'image/png' : job.photo?.type ?? 'image/jpeg';
          reference = await edit(source, sketchPrompt, type);
          if (!await isLandscapeJPEG(reference)) throw new Error('Reference sketch must be a 4:3 JPEG');
          await blobs.set(id + '/reference-sketch.jpg', reference);
        }
        stage = 'Traditional palette selection';
        if (!job.palette) {
          const palette = await choosePalette(reference);
          job.assignments = paintAssignments(palette);
          job.palette = palette;
          await blobs.setJSON(key, job);
        }
        stage = 'Traditional rendering';
        let rendering = await read('traditional.jpg');
        if (!await isLandscapeJPEG(rendering)) {
          rendering = await edit(reference, renderingPrompt(job.assignments));
          if (!await isLandscapeJPEG(rendering)) throw new Error('Traditional rendering must be a 4:3 JPEG');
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
