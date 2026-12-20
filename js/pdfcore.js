// Écriture d'un PDF minimal d'une page : un titre, une image JPEG et une légende. Logique pure, sans dépendance.
const enc = (s) => Uint8Array.from(s, (c) => { const k = c.charCodeAt(0); return k < 256 ? k : 63; }); // Latin-1 (WinAnsi) ; le reste devient « ? »
const esc = (s) => s.replace(/[\\()]/g, '\\$&').replace(/[\r\n]+/g, ' ');

// jpeg : Uint8Array du fichier JPEG ; w, h : sa taille en pixels. Retourne un Uint8Array (le PDF).
export function makePdf(jpeg, w, h, title = '', caption = '') {
  const land = w >= h, PW = land ? 842 : 595, PH = land ? 595 : 842, M = 28, top = title ? 46 : M, bot = caption ? 40 : M;
  const aw = PW - 2 * M, ah = PH - top - bot, k = Math.min(aw / w, ah / h), iw = w * k, ih = h * k, ix = (PW - iw) / 2, iy = PH - top - ih;
  const f = (n) => (Math.round(n * 100) / 100).toString();
  let content = '';
  if (title) content += `BT /F1 16 Tf ${M} ${PH - 32} Td (${esc(title)}) Tj ET\n`;
  content += `q ${f(iw)} 0 0 ${f(ih)} ${f(ix)} ${f(iy)} cm /Im0 Do Q\n`;
  if (caption) content += `BT /F1 9 Tf ${M} ${M - 6} Td (${esc(caption)}) Tj ET\n`;
  const objs = [
    enc('<< /Type /Catalog /Pages 2 0 R >>'),
    enc('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    enc(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>`),
    enc(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    [enc(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, enc('\nendstream')],
    enc('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
  ];
  const parts = [enc('%PDF-1.4\n')], offsets = [];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    const chunks = [enc(`${i + 1} 0 obj\n`), ...(Array.isArray(o) ? o : [o]), enc('\nendobj\n')];
    for (const c of chunks) { parts.push(c); pos += c.length; }
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(enc(xref));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
