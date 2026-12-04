import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export async function crestwoodPDF(job, rendering) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Crestwood Painting Color Ideas');
  pdf.setCreationDate(new Date(job.created));
  pdf.setModificationDate(new Date(job.created));
  const page = pdf.addPage([612, 792]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.13, 0.29, 0.22);
  const ink = rgb(0.12, 0.19, 0.16);

  function text(value, x, y, size, font = regular, color = ink) {
    page.drawText(value, { x, y, size, font, color });
  }

  // Standard PDF fonts use WinAnsi. Preserve supported address characters.
  const address = Array.from(job.lead.address, char => {
    try {
      regular.encodeText(char);
      return char;
    } catch {
      return char.normalize('NFKD').replace(/[^ -~]/g, '') || '?';
    }
  }).join('');
  const date = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long', timeZone: 'America/Chicago'
  }).format(new Date(job.created));

  text('Crestwood Painting', 36, 745, 10, bold, green);
  text('Color Ideas', 36, 721, 18, bold);
  page.drawText(address, { x: 36, y: 703, maxWidth: 540, lineHeight: 11, size: 9, font: regular, color: ink });
  text(date, 36, 669, 9);
  text(job.option, 36, 642, 15, bold);

  const image = await pdf.embedJpg(rendering);
  const { width, height } = image.scaleToFit(540, 405);
  page.drawImage(image, { x: (612 - width) / 2, y: 630 - height, width, height });

  const paletteTop = 610 - height;
  job.assignments.forEach(({ role, name, hex, surfaces }, index) => {
    const x = 36 + index % 2 * 274;
    const y = paletteTop - Math.floor(index / 2) * 40;
    const [r, g, b] = hex.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
    page.drawRectangle({ x, y: y - 24, width: 24, height: 24, color: rgb(r, g, b), borderColor: ink, borderWidth: 0.5 });
    text(role + ' | ' + name, x + 32, y - 9, 10, bold);
    page.drawText(surfaces, {
      x: x + 32, y: y - 22, maxWidth: 221, lineHeight: 10, size: 9, font: regular, color: ink
    });
  });

  text('Application Notes', 36, paletteTop - 98, 10, bold);
  text('Retain existing unpainted surfaces and factory finishes.', 36, paletteTop - 113, 10);
  text('Review placement and sample colors on the house before painting.', 36, paletteTop - 128, 10);
  text('Crestwood Painting | crestwoodpainting.com', 36, 36, 9, regular, green);
  text('1', 571, 36, 9);
  return pdf.save();
}
