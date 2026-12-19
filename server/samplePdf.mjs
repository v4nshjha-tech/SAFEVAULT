// Pure Node PDF 1.4 generator for sample/seed vault documents so PDF Preview works out of the box
function escapePdfText(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export function createSimplePdfBuffer({ title, subtitle, lines }) {
  const safeTitle = escapePdfText(title);
  const safeSub = escapePdfText(subtitle || 'SafeVault Certified Digital Vault Document');

  const ops = [];
  // Header banner background
  ops.push('0.06 0.11 0.19 rg');
  ops.push('40 715 515 70 re f');
  // Accent bar
  ops.push('0.08 0.72 0.65 rg');
  ops.push('40 712 515 4 re f');

  // Header text
  ops.push('BT');
  ops.push('/F2 18 Tf');
  ops.push('0.95 0.98 1.0 rg');
  ops.push('56 756 Td');
  ops.push(`(${safeTitle}) Tj`);
  ops.push('/F1 10 Tf');
  ops.push('0.64 0.85 0.84 rg');
  ops.push('0 -18 Td');
  ops.push(`(${safeSub}) Tj`);
  ops.push('ET');

  // Body border box
  ops.push('0.88 0.91 0.95 RG');
  ops.push('1 w');
  ops.push('40 120 515 570 re S');

  // Body lines
  ops.push('BT');
  ops.push('/F1 11 Tf');
  ops.push('0.12 0.16 0.24 rg');
  let y = 664;
  for (const line of lines) {
    if (y < 145) break;
    const isHeading = line.startsWith('## ');
    if (isHeading) {
      ops.push('/F2 12 Tf');
      ops.push('0.05 0.45 0.44 rg');
      ops.push(`1 0 0 1 58 ${y} Tm`);
      ops.push(`(${escapePdfText(line.slice(3))}) Tj`);
      ops.push('/F1 11 Tf');
      ops.push('0.12 0.16 0.24 rg');
      y -= 22;
    } else if (line === '') {
      y -= 12;
    } else {
      ops.push(`1 0 0 1 58 ${y} Tm`);
      ops.push(`(${escapePdfText(line)}) Tj`);
      y -= 18;
    }
  }
  ops.push('ET');

  // Footer
  ops.push('BT');
  ops.push('/F1 9 Tf');
  ops.push('0.45 0.50 0.58 rg');
  ops.push('56 88 Td');
  ops.push('(Encrypted with AES-256-GCM inside SafeVault Digital Document Management Platform) Tj');
  ops.push('ET');

  const contentStream = ops.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'utf8')} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
