import type {
  DocumentSlide,
  DocumentSpreadsheet,
  StructuredDocument,
} from '../types';

export interface DocumentValidationIssue {
  severity: 'error' | 'warning';
  message: string;
}

export interface DocumentValidationReport {
  valid: boolean;
  issues: DocumentValidationIssue[];
  stats: {
    sections: number;
    slides: number;
    sheets: number;
    words: number;
  };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function safeSlug(name: string): string {
  return (
    (name || 'document')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'document'
  );
}

function cleanHex(color?: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(color || '')
    ? (color as string).slice(1).toUpperCase()
    : '1D4ED8';
}

export function validateStructuredDocument(
  docData: StructuredDocument
): DocumentValidationReport {
  const issues: DocumentValidationIssue[] = [];
  if (!docData.title || !docData.title.trim()) {
    issues.push({ severity: 'error', message: 'Document title is empty.' });
  }
  const sections = Array.isArray(docData.sections) ? docData.sections : [];
  const slides = Array.isArray(docData.slides) ? docData.slides : [];
  const sheets = Array.isArray(docData.sheets) ? docData.sheets : [];

  if (sections.length === 0 && slides.length === 0 && sheets.length === 0) {
    issues.push({
      severity: 'error',
      message: 'Document must contain at least one section, slide, or spreadsheet tab.',
    });
  }

  let words = 0;
  sections.forEach((sec, idx) => {
    if (!sec.heading?.trim()) {
      issues.push({ severity: 'warning', message: `Section ${idx + 1} is missing a heading.` });
    }
    const secWords =
      (sec.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length +
      (sec.bullets || []).join(' ').split(/\s+/).filter(Boolean).length;
    words += secWords;

    if (sec.table?.headers?.length) {
      const colCount = sec.table.headers.length;
      const mismatched = (sec.table.rows || []).some((r) => r.length !== colCount);
      if (mismatched) {
        issues.push({
          severity: 'warning',
          message: `Table in "${sec.heading || `Section ${idx + 1}`}" has row column mismatches; cells will be padded on export.`,
        });
      }
    }
  });

  sheets.forEach((sh, idx) => {
    if (!sh.columns?.length) {
      issues.push({
        severity: 'warning',
        message: `Spreadsheet "${sh.name || `Sheet ${idx + 1}`}" has no column headers.`,
      });
    }
  });

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    stats: {
      sections: sections.length,
      slides: slides.length,
      sheets: sheets.length,
      words,
    },
  };
}

export async function exportDocumentAsDocx(docData: StructuredDocument): Promise<void> {
  const {
    AlignmentType,
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');
  const accent = cleanHex(docData.accentColor);
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      children: [
        new TextRun({
          text: (docData.documentType || 'DOCUMENT').toUpperCase(),
          bold: true,
          color: accent,
          size: 20,
        }),
      ],
      spacing: { after: 120 },
    }),
    new Paragraph({
      text: docData.title || 'Untitled Document',
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
  ];

  if (docData.subtitle) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: docData.subtitle,
            color: '475569',
            size: 24,
          }),
        ],
        spacing: { after: 180 },
      })
    );
  }

  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `Prepared by ${docData.author || 'ForgeWorks Studio'} · ${
            docData.date || new Date().toLocaleDateString()
          }`,
          italics: true,
          color: '64748B',
          size: 20,
        }),
      ],
      spacing: { after: 360 },
    })
  );

  docData.sections.forEach((sec, idx) => {
    children.push(
      new Paragraph({
        text: `${idx + 1}. ${sec.heading}`,
        heading: sec.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 120 },
      })
    );

    (sec.paragraphs || []).forEach((p) => {
      children.push(
        new Paragraph({
          text: p,
          spacing: { after: 140 },
        })
      );
    });

    (sec.bullets || []).forEach((b) => {
      children.push(
        new Paragraph({
          text: b,
          bullet: { level: 0 },
          spacing: { after: 80 },
        })
      );
    });

    if (sec.callout) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: sec.callout,
              italics: true,
              color: '1E293B',
            }),
          ],
          shading: {
            type: ShadingType.SOLID,
            color: 'F1F5F9',
          },
          spacing: { before: 120, after: 160 },
        })
      );
    }

    if (sec.table && sec.table.headers?.length > 0) {
      const colCount = sec.table.headers.length;
      const headerRow = new TableRow({
        children: sec.table.headers.map(
          (h) =>
            new TableCell({
              shading: { type: ShadingType.SOLID, color: accent },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [new TextRun({ text: String(h), bold: true, color: 'FFFFFF', size: 20 })],
                }),
              ],
            })
        ),
      });

      const dataRows = (sec.table.rows || []).map(
        (row, rIdx) =>
          new TableRow({
            children: Array.from({ length: colCount }, (_, cIdx) => {
              const cellText = row[cIdx] !== undefined ? String(row[cIdx]) : '';
              return new TableCell({
                shading:
                  rIdx % 2 === 1 ? { type: ShadingType.SOLID, color: 'F8FAFC' } : undefined,
                children: [new Paragraph({ text: cellText })],
              });
            }),
          })
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...dataRows],
        })
      );
      children.push(new Paragraph({ text: '', spacing: { after: 160 } }));
    }
  });

  const doc = new Document({
    creator: docData.author || 'ForgeWorks Studio',
    title: docData.title || 'ForgeWorks Document',
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${safeSlug(docData.title)}.docx`);
}

export function deriveSlidesFromDocument(docData: StructuredDocument): DocumentSlide[] {
  if (Array.isArray(docData.slides) && docData.slides.length > 0) {
    return docData.slides;
  }
  return docData.sections.map((sec) => ({
    id: `slide_${sec.id}`,
    title: sec.heading,
    layout: sec.chart ? 'metrics' : 'content',
    bullets:
      sec.bullets && sec.bullets.length > 0
        ? sec.bullets
        : (sec.paragraphs || [])
            .slice(0, 4)
            .map((p) => (p.length > 160 ? `${p.slice(0, 157)}...` : p)),
    speakerNotes: (sec.paragraphs || []).join('\n\n'),
    metricCards: sec.chart
      ? sec.chart.labels.slice(0, 4).map((lbl, idx) => ({
          label: lbl,
          value: `${sec.chart?.values?.[idx] ?? 0}${sec.chart?.unit ? ` ${sec.chart.unit}` : ''}`,
        }))
      : undefined,
  }));
}

export async function exportDocumentAsPptx(docData: StructuredDocument): Promise<void> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const accent = cleanHex(docData.accentColor);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = docData.author || 'ForgeWorks Studio';
  pptx.title = docData.title || 'ForgeWorks Presentation';

  // Title slide
  const cover = pptx.addSlide();
  cover.background = { color: '0F172A' };
  cover.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 10,
    h: 0.16,
    fill: { color: accent },
  });
  cover.addText((docData.documentType || 'PRESENTATION').toUpperCase(), {
    x: 0.8,
    y: 1.2,
    w: 8.4,
    fontSize: 12,
    bold: true,
    color: '93C5FD',
  });
  cover.addText(docData.title || 'Untitled Presentation', {
    x: 0.8,
    y: 1.75,
    w: 8.4,
    fontSize: 32,
    bold: true,
    color: 'FFFFFF',
  });
  if (docData.subtitle) {
    cover.addText(docData.subtitle, {
      x: 0.8,
      y: 3.1,
      w: 8.4,
      fontSize: 16,
      color: 'CBD5E1',
    });
  }
  cover.addText(
    `${docData.author || 'ForgeWorks Studio'} · ${docData.date || new Date().toLocaleDateString()}`,
    {
      x: 0.8,
      y: 4.8,
      w: 8.4,
      fontSize: 11,
      color: '94A3B8',
    }
  );

  const slides = deriveSlidesFromDocument(docData);
  slides.forEach((sl, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 10,
      h: 0.08,
      fill: { color: accent },
    });
    slide.addText(`${idx + 1}. ${sl.title}`, {
      x: 0.65,
      y: 0.35,
      w: 8.7,
      fontSize: 22,
      bold: true,
      color: '0F172A',
    });

    if (sl.subtitle) {
      slide.addText(sl.subtitle, {
        x: 0.65,
        y: 0.85,
        w: 8.7,
        fontSize: 12,
        color: '64748B',
      });
    }

    const bodyStartY = sl.subtitle ? 1.25 : 1.1;

    if (sl.metricCards && sl.metricCards.length > 0) {
      const cardW = 8.7 / Math.min(4, sl.metricCards.length);
      sl.metricCards.slice(0, 4).forEach((mc, mIdx) => {
        const cx = 0.65 + mIdx * cardW;
        slide.addShape(pptx.ShapeType.roundRect, {
          x: cx + 0.06,
          y: bodyStartY,
          w: cardW - 0.12,
          h: 1.1,
          fill: { color: 'F8FAFC' },
          line: { color: 'CBD5E1', width: 1 },
        });
        slide.addText(mc.label, {
          x: cx + 0.16,
          y: bodyStartY + 0.14,
          w: cardW - 0.32,
          fontSize: 10,
          color: '64748B',
        });
        slide.addText(mc.value, {
          x: cx + 0.16,
          y: bodyStartY + 0.45,
          w: cardW - 0.32,
          fontSize: 18,
          bold: true,
          color: accent,
        });
      });
    }

    if (sl.bullets.length > 0) {
      const bulletsY = sl.metricCards && sl.metricCards.length > 0 ? bodyStartY + 1.35 : bodyStartY;
      slide.addText(
        sl.bullets.slice(0, 7).map((b) => ({
          text: b,
          options: { bullet: true, breakLine: true },
        })),
        {
          x: 0.7,
          y: bulletsY,
          w: 8.6,
          h: 3.6,
          fontSize: 14,
          color: '334155',
          valign: 'top',
          paraSpaceAfter: 9,
        }
      );
    }

    if (sl.speakerNotes) {
      slide.addNotes(sl.speakerNotes);
    }
  });

  await pptx.writeFile({ fileName: `${safeSlug(docData.title)}.pptx` });
}

export function deriveSheetsFromDocument(docData: StructuredDocument): DocumentSpreadsheet[] {
  if (Array.isArray(docData.sheets) && docData.sheets.length > 0) {
    return docData.sheets;
  }
  const sheets: DocumentSpreadsheet[] = [];
  docData.sections.forEach((sec, idx) => {
    if (sec.table && sec.table.headers?.length > 0) {
      sheets.push({
        id: `sheet_${sec.id || idx}`,
        name: (sec.heading || `Table ${idx + 1}`).replace(/[\\/?*\[\]:]/g, '').slice(0, 28),
        columns: sec.table.headers,
        rows: sec.table.rows || [],
      });
    }
  });
  if (sheets.length === 0) {
    sheets.push({
      id: 'sheet_summary',
      name: 'Document Summary',
      columns: ['Section #', 'Heading', 'Summary'],
      rows: docData.sections.map((sec, idx) => [
        idx + 1,
        sec.heading,
        (sec.paragraphs?.[0] || sec.bullets?.[0] || '').slice(0, 240),
      ]),
    });
  }
  return sheets;
}

export async function exportDocumentAsXlsx(docData: StructuredDocument): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const sheets = deriveSheetsFromDocument(docData);
  const usedNames = new Set<string>();

  const overviewAoa = [
    ['Title', docData.title],
    ['Subtitle', docData.subtitle],
    ['Document Type', docData.documentType],
    ['Author', docData.author],
    ['Date', docData.date],
    [],
    ['Section #', 'Heading', 'Paragraph Count'],
    ...docData.sections.map((s, idx) => [idx + 1, s.heading, (s.paragraphs || []).length]),
  ];
  const overviewWs = XLSX.utils.aoa_to_sheet(overviewAoa);
  XLSX.utils.book_append_sheet(wb, overviewWs, 'Overview');
  usedNames.add('Overview');

  sheets.forEach((sh, idx) => {
    const base = (sh.name || `Sheet ${idx + 1}`).replace(/[\\/?*\[\]:]/g, '').slice(0, 28) || `Sheet${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base.slice(0, 25)}_${suffix}`;
      suffix++;
    }
    usedNames.add(candidate);

    const aoa: Array<Array<string | number>> = [sh.columns, ...(sh.rows || [])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, candidate);
  });

  XLSX.writeFile(wb, `${safeSlug(docData.title)}.xlsx`);
}
