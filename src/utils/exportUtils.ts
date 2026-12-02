import type { ProjectRecord, StructuredDocument } from '../types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(name: string): string {
  return (name || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'project';
}

export async function exportProjectAsZip(project: ProjectRecord): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const file of project.files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    zip.file(cleanPath, file.content);
  }
  if (project.buildAndDeployNotes) {
    zip.file(
      'BUILD_AND_DEPLOY.md',
      `# ${project.title}\n\nTech Stack: ${project.techStack}\n\n## Build & Deployment\n${project.buildAndDeployNotes}\n\n## Notes & Scope\n${project.limitations}\n`
    );
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `${safeSlug(project.title)}.zip`);
}

export async function exportDocumentAsPdf(docData: StructuredDocument): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 52;
  const maxWidth = pageWidth - marginX * 2;
  let y = 80;

  const accentHex = /^#[0-9A-Fa-f]{6}$/.test(docData.accentColor || '')
    ? docData.accentColor
    : '#1D4ED8';
  const r = parseInt(accentHex.slice(1, 3), 16);
  const g = parseInt(accentHex.slice(3, 5), 16);
  const b = parseInt(accentHex.slice(5, 7), 16);

  // Cover page
  pdf.setFillColor(r, g, b);
  pdf.rect(0, 0, pageWidth, 14, 'F');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(r, g, b);
  pdf.text((docData.documentType || 'DOCUMENT').toUpperCase(), marginX, 110);

  pdf.setFontSize(28);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(docData.title || 'Untitled Document', maxWidth);
  pdf.text(titleLines, marginX, 150);

  const afterTitleY = 150 + titleLines.length * 34;
  if (docData.subtitle) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(14);
    pdf.setTextColor(71, 85, 105);
    const subLines = pdf.splitTextToSize(docData.subtitle, maxWidth);
    pdf.text(subLines, marginX, afterTitleY + 8);
  }

  pdf.setDrawColor(226, 232, 240);
  pdf.line(marginX, pageHeight - 130, pageWidth - marginX, pageHeight - 130);
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`Prepared by: ${docData.author || 'ForgeWorks Studio'}`, marginX, pageHeight - 105);
  pdf.text(`Date: ${docData.date || new Date().toLocaleDateString()}`, marginX, pageHeight - 88);

  // Table of Contents page
  pdf.addPage();
  y = 64;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Contents', marginX, y);
  y += 28;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  docData.sections.forEach((sec, idx) => {
    if (y > pageHeight - 64) {
      pdf.addPage();
      y = 64;
    }
    pdf.setTextColor(30, 41, 59);
    const label = `${idx + 1}. ${sec.heading}`;
    const wrapped = pdf.splitTextToSize(label, maxWidth);
    pdf.text(wrapped, marginX + (sec.level > 1 ? 14 : 0), y);
    y += wrapped.length * 16 + 4;
  });

  // Content pages
  pdf.addPage();
  y = 64;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 60) {
      pdf.addPage();
      y = 64;
    }
  };

  docData.sections.forEach((sec, idx) => {
    ensureSpace(56);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(sec.level === 1 ? 16 : 13);
    pdf.setTextColor(r, g, b);
    const headingLines = pdf.splitTextToSize(`${idx + 1}. ${sec.heading}`, maxWidth);
    pdf.text(headingLines, marginX, y);
    y += headingLines.length * (sec.level === 1 ? 21 : 17) + 6;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10.5);
    pdf.setTextColor(30, 41, 59);

    for (const para of sec.paragraphs || []) {
      const lines = pdf.splitTextToSize(para, maxWidth);
      ensureSpace(lines.length * 15 + 10);
      pdf.text(lines, marginX, y);
      y += lines.length * 15 + 8;
    }

    if (sec.bullets && sec.bullets.length > 0) {
      for (const bullet of sec.bullets) {
        const lines = pdf.splitTextToSize(`•  ${bullet}`, maxWidth - 14);
        ensureSpace(lines.length * 14 + 6);
        pdf.text(lines, marginX + 10, y);
        y += lines.length * 14 + 5;
      }
      y += 6;
    }

    if (sec.callout) {
      const cLines = pdf.splitTextToSize(sec.callout, maxWidth - 24);
      const boxH = cLines.length * 14 + 20;
      ensureSpace(boxH + 12);
      pdf.setFillColor(241, 245, 249);
      pdf.roundedRect(marginX, y - 10, maxWidth, boxH, 4, 4, 'F');
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(10);
      pdf.setTextColor(51, 65, 85);
      pdf.text(cLines, marginX + 12, y + 6);
      y += boxH + 10;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
    }

    if (sec.table && sec.table.headers?.length > 0) {
      const colCount = sec.table.headers.length;
      const colW = maxWidth / colCount;
      const rowH = 22;
      ensureSpace(rowH * 2 + 12);

      // Header row
      pdf.setFillColor(r, g, b);
      pdf.rect(marginX, y, maxWidth, rowH, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(255, 255, 255);
      sec.table.headers.forEach((h, cIdx) => {
        const cellText = String(h).slice(0, 26);
        pdf.text(cellText, marginX + cIdx * colW + 6, y + 14);
      });
      y += rowH;

      // Body rows
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(30, 41, 59);
      (sec.table.rows || []).forEach((row, rIdx) => {
        ensureSpace(rowH + 8);
        if (rIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252);
          pdf.rect(marginX, y, maxWidth, rowH, 'F');
        }
        pdf.setDrawColor(226, 232, 240);
        pdf.rect(marginX, y, maxWidth, rowH, 'S');
        row.slice(0, colCount).forEach((cell, cIdx) => {
          pdf.text(String(cell).slice(0, 28), marginX + cIdx * colW + 6, y + 14);
        });
        y += rowH;
      });
      y += 14;
    }

    if (sec.chart && sec.chart.values?.length > 0) {
      const chartH = 120;
      ensureSpace(chartH + 36);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(sec.chart.title || 'Data Chart', marginX, y);
      y += 12;

      const maxVal = Math.max(...sec.chart.values, 1);
      const barCount = sec.chart.values.length;
      const barSlot = maxWidth / barCount;
      const barW = Math.min(36, barSlot * 0.6);

      pdf.setDrawColor(226, 232, 240);
      pdf.line(marginX, y + chartH - 22, marginX + maxWidth, y + chartH - 22);

      sec.chart.values.forEach((val, idxBar) => {
        const h = ((val / maxVal) * (chartH - 42));
        const bx = marginX + idxBar * barSlot + (barSlot - barW) / 2;
        const by = y + chartH - 22 - h;
        pdf.setFillColor(r, g, b);
        pdf.rect(bx, by, barW, h, 'F');

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(71, 85, 105);
        const lbl = String(sec.chart?.labels?.[idxBar] || '').slice(0, 10);
        pdf.text(lbl, bx, y + chartH - 10);
        pdf.text(String(val), bx, by - 4);
      });
      y += chartH + 16;
    }

    y += 10;
  });

  // Page numbers
  const totalPages = pdf.getNumberOfPages();
  for (let p = 2; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`${docData.title} — Page ${p} of ${totalPages}`, marginX, pageHeight - 28);
  }

  pdf.save(`${safeSlug(docData.title)}.pdf`);
}

export function exportDocumentAsWordDoc(docData: StructuredDocument): void {
  const sectionsHtml = docData.sections
    .map((sec, idx) => {
      const paras = (sec.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('');
      const bullets =
        sec.bullets && sec.bullets.length
          ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
          : '';
      const table =
        sec.table && sec.table.headers?.length
          ? `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;margin:12px 0;">
              <thead><tr style="background:#f1f5f9;">${sec.table.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
              <tbody>${(sec.table.rows || []).map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
            </table>`
          : '';
      const callout = sec.callout
        ? `<blockquote style="background:#f8fafc;padding:10px 14px;border:1px solid #cbd5e1;margin:12px 0;">${escapeHtml(sec.callout)}</blockquote>`
        : '';
      return `<h2>${idx + 1}. ${escapeHtml(sec.heading)}</h2>${paras}${bullets}${callout}${table}`;
    })
    .join('\n');

  const docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeHtml(docData.title)}</title>
<style>body{font-family:Calibri,Arial,sans-serif;line-height:1.5;color:#1e293b;margin:40px;}h1{font-size:24pt;}h2{font-size:15pt;color:#1d4ed8;margin-top:20pt;}</style>
</head>
<body>
<h1>${escapeHtml(docData.title)}</h1>
<p><strong>${escapeHtml(docData.subtitle)}</strong></p>
<p><em>${escapeHtml(docData.author)} | ${escapeHtml(docData.date)}</em></p>
<hr/>
${sectionsHtml}
</body></html>`;

  const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword' });
  triggerDownload(blob, `${safeSlug(docData.title)}.doc`);
}

export function exportDocumentAsTxt(docData: StructuredDocument): void {
  const lines: string[] = [
    docData.title,
    docData.subtitle,
    `${docData.author} | ${docData.date}`,
    '='.repeat(60),
    '',
  ];
  docData.sections.forEach((sec, idx) => {
    lines.push(`${idx + 1}. ${sec.heading}`);
    lines.push('-'.repeat(40));
    (sec.paragraphs || []).forEach((p) => lines.push(p, ''));
    (sec.bullets || []).forEach((b) => lines.push(`  * ${b}`));
    if (sec.callout) lines.push(`[Note] ${sec.callout}`, '');
    if (sec.table) {
      lines.push(sec.table.headers.join(' | '));
      (sec.table.rows || []).forEach((r) => lines.push(r.join(' | ')));
      lines.push('');
    }
    lines.push('');
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(docData.title)}.txt`);
}

export function exportSvgAsFile(svgMarkup: string, filename: string): void {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, filename.endsWith('.svg') ? filename : `${filename}.svg`);
}

export function exportSvgAsPng(svgMarkup: string, filename: string): void {
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const width = img.naturalWidth || 1024;
    const height = img.naturalHeight || 1024;
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) {
          triggerDownload(pngBlob, filename.endsWith('.png') ? filename : `${filename}.png`);
        }
        URL.revokeObjectURL(url);
      }, 'image/png');
    } else {
      URL.revokeObjectURL(url);
    }
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
