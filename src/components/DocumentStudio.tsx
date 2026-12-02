import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Presentation,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  DocumentSection,
  DocumentSlide,
  DocumentSpreadsheet,
  DocumentTemplateKind,
  ProjectFile,
  StructuredDocument,
} from '../types';
import {
  exportDocumentAsPdf,
  exportDocumentAsTxt,
  exportDocumentAsWordDoc,
} from '../utils/exportUtils';
import {
  deriveSheetsFromDocument,
  deriveSlidesFromDocument,
  exportDocumentAsDocx,
  exportDocumentAsPptx,
  exportDocumentAsXlsx,
  validateStructuredDocument,
} from '../utils/documentExportUtils';
import { requestDocumentExpansion } from '../services/aiClient';

interface DocumentStudioProps {
  files: ProjectFile[];
  onUpdateDocumentFile: (newJsonContent: string, markdownContent?: string) => void;
}

const TEMPLATE_PRESETS: Array<{
  id: DocumentTemplateKind;
  label: string;
  docType: string;
  accent: string;
}> = [
  { id: 'report', label: 'Business Report', docType: 'Executive Business Report', accent: '#1D4ED8' },
  { id: 'resume', label: 'Resume / CV', docType: 'Curriculum Vitae', accent: '#0F172A' },
  { id: 'letter', label: 'Formal Letter', docType: 'Executive Correspondence', accent: '#047857' },
  { id: 'educational', label: 'Study Guide', docType: 'Educational Guide', accent: '#4338CA' },
  { id: 'presentation', label: 'Slide Deck', docType: 'Presentation Deck', accent: '#0369A1' },
  { id: 'spreadsheet', label: 'Data Workbook', docType: 'Financial & Data Workbook', accent: '#15803D' },
];

function parseDocument(files: ProjectFile[]): StructuredDocument | null {
  const docFile =
    files.find((f) => f.path.endsWith('document.json')) ||
    files.find((f) => f.path.endsWith('.json'));
  if (!docFile) return null;
  try {
    const parsed = JSON.parse(docFile.content) as StructuredDocument;
    if (!parsed || !Array.isArray(parsed.sections)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function toMarkdown(docData: StructuredDocument): string {
  const lines = [
    `# ${docData.title}`,
    `_${docData.subtitle}_`,
    '',
    `${docData.author} · ${docData.date}`,
    '',
  ];
  docData.sections.forEach((sec, idx) => {
    lines.push(`${'#'.repeat(Math.min(3, sec.level + 1))} ${idx + 1}. ${sec.heading}`, '');
    (sec.paragraphs || []).forEach((p) => lines.push(p, ''));
    (sec.bullets || []).forEach((b) => lines.push(`- ${b}`));
    if (sec.bullets?.length) lines.push('');
    if (sec.callout) lines.push(`> ${sec.callout}`, '');
    if (sec.table?.headers?.length) {
      lines.push(`| ${sec.table.headers.join(' | ')} |`);
      lines.push(`| ${sec.table.headers.map(() => '---').join(' | ')} |`);
      (sec.table.rows || []).forEach((r) => lines.push(`| ${r.join(' | ')} |`));
      lines.push('');
    }
  });
  return lines.join('\n');
}

function renderSvgChart(chart: NonNullable<DocumentSection['chart']>, accent: string) {
  const values = chart.values || [];
  const labels = chart.labels || [];
  if (values.length === 0) return null;
  const maxVal = Math.max(...values, 1);
  const width = 560;
  const height = 190;
  const padX = 36;
  const padY = 28;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;

  if (chart.type === 'line') {
    const stepX = values.length > 1 ? chartW / (values.length - 1) : chartW;
    const points = values
      .map((v, i) => {
        const x = padX + i * stepX;
        const y = padY + chartH - (v / maxVal) * chartH;
        return `${x},${y}`;
      })
      .join(' ');
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <line
          x1={padX}
          y1={padY + chartH}
          x2={width - padX}
          y2={padY + chartH}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <polyline fill="none" stroke={accent} strokeWidth="2.5" points={points} />
        {values.map((v, i) => {
          const x = padX + i * stepX;
          const y = padY + chartH - (v / maxVal) * chartH;
          return (
            <g key={i}>
              <circle cx={x} cy={y} r="4" fill={accent} />
              <text x={x} y={y - 8} textAnchor="middle" fontSize="10" fill="#475569">
                {v}
              </text>
              <text x={x} y={height - 6} textAnchor="middle" fontSize="10" fill="#64748b">
                {(labels[i] || '').slice(0, 10)}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  const slotW = chartW / values.length;
  const barW = Math.min(44, slotW * 0.58);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
      <line
        x1={padX}
        y1={padY + chartH}
        x2={width - padX}
        y2={padY + chartH}
        stroke="#cbd5e1"
        strokeWidth="1"
      />
      {values.map((v, i) => {
        const barH = (v / maxVal) * chartH;
        const x = padX + i * slotW + (slotW - barW) / 2;
        const y = padY + chartH - barH;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={barH} rx="3" fill={accent} opacity={0.9} />
            <text x={x + barW / 2} y={y - 6} textAnchor="middle" fontSize="10" fill="#475569">
              {v}
            </text>
            <text x={x + barW / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#64748b">
              {(labels[i] || '').slice(0, 10)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const DocumentStudio: React.FC<DocumentStudioProps> = ({ files, onUpdateDocumentFile }) => {
  const docData = useMemo(() => parseDocument(files), [files]);
  const [viewMode, setViewMode] = useState<'paper' | 'slides' | 'spreadsheet'>('paper');
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editHeading, setEditHeading] = useState('');
  const [editBody, setEditBody] = useState('');
  const [expanding, setExpanding] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [expandError, setExpandError] = useState<string | null>(null);
  const [showValidation, setShowValidation] = useState(false);

  const validationReport = useMemo(
    () => (docData ? validateStructuredDocument(docData) : null),
    [docData]
  );

  if (!docData) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className="w-8 h-8 text-slate-400 mb-3" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Document preview unavailable
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">
          The active project does not contain a valid structured document.json file. Check the Code Editor tab to inspect or repair it.
        </p>
      </div>
    );
  }

  const accent = /^#[0-9A-Fa-f]{6}$/.test(docData.accentColor || '')
    ? docData.accentColor
    : '#2563EB';

  const slides: DocumentSlide[] = deriveSlidesFromDocument(docData);
  const sheets: DocumentSpreadsheet[] = deriveSheetsFromDocument(docData);

  const wordCount = docData.sections.reduce((acc, sec) => {
    const pWords = (sec.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length;
    const bWords = (sec.bullets || []).join(' ').split(/\s+/).filter(Boolean).length;
    return acc + pWords + bWords + 12;
  }, 0);
  const estimatedPages = Math.max(
    3,
    Math.ceil(wordCount / 280) + 2 + docData.sections.filter((s) => s.table || s.chart).length
  );

  const commitDoc = (nextDoc: StructuredDocument) => {
    onUpdateDocumentFile(JSON.stringify(nextDoc, null, 2), toMarkdown(nextDoc));
  };

  const applyTemplatePreset = (presetId: DocumentTemplateKind) => {
    const preset = TEMPLATE_PRESETS.find((t) => t.id === presetId);
    if (!preset) return;
    commitDoc({
      ...docData,
      templateKind: preset.id,
      documentType: preset.docType,
      accentColor: preset.accent,
    });
    if (preset.id === 'presentation') setViewMode('slides');
    else if (preset.id === 'spreadsheet') setViewMode('spreadsheet');
    else setViewMode('paper');
  };

  const startEdit = (sec: DocumentSection) => {
    setEditingSectionId(sec.id);
    setEditHeading(sec.heading);
    setEditBody((sec.paragraphs || []).join('\n\n'));
  };

  const saveEdit = (secId: string) => {
    const nextSections = docData.sections.map((s) =>
      s.id === secId
        ? {
            ...s,
            heading: editHeading.trim() || s.heading,
            paragraphs: editBody
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean),
          }
        : s
    );
    commitDoc({ ...docData, sections: nextSections });
    setEditingSectionId(null);
  };

  const deleteSection = (secId: string) => {
    commitDoc({
      ...docData,
      sections: docData.sections.filter((s) => s.id !== secId),
    });
  };

  const addBlankSection = () => {
    const newSec: DocumentSection = {
      id: `sec_${Date.now().toString(36)}`,
      heading: 'New Section',
      level: 1,
      paragraphs: ['Add detailed analysis, operational metrics, or narrative prose here.'],
    };
    commitDoc({ ...docData, sections: [...docData.sections, newSec] });
    startEdit(newSec);
  };

  const handleAddSlide = () => {
    const nextSlide: DocumentSlide = {
      id: `slide_${Date.now().toString(36)}`,
      layout: 'content',
      title: `Slide ${slides.length + 1}: Key Takeaways`,
      bullets: ['Primary strategic insight', 'Supporting KPI metric', 'Recommended next action'],
      speakerNotes: 'Add presenter speaker notes here.',
    };
    commitDoc({ ...docData, slides: [...slides, nextSlide] });
  };

  const handleUpdateSlide = (slideId: string, patch: Partial<DocumentSlide>) => {
    const nextSlides = slides.map((s) => (s.id === slideId ? { ...s, ...patch } : s));
    commitDoc({ ...docData, slides: nextSlides });
  };

  const handleUpdateSheetCell = (sheetIdx: number, rowIdx: number, colIdx: number, rawVal: string) => {
    const numVal = Number(rawVal);
    const val: string | number =
      rawVal.trim() !== '' && !Number.isNaN(numVal) && /^-?\d+(\.\d+)?$/.test(rawVal.trim())
        ? numVal
        : rawVal;
    const nextSheets = sheets.map((sh, sIdx) => {
      if (sIdx !== sheetIdx) return sh;
      const nextRows = sh.rows.map((r, rIdx) =>
        rIdx === rowIdx ? r.map((c, cIdx) => (cIdx === colIdx ? val : c)) : r
      );
      return { ...sh, rows: nextRows };
    });
    commitDoc({ ...docData, sheets: nextSheets });
  };

  const handleAddSheetRow = (sheetIdx: number) => {
    const nextSheets = sheets.map((sh, sIdx) => {
      if (sIdx !== sheetIdx) return sh;
      const blank = sh.columns.map(() => '');
      return { ...sh, rows: [...sh.rows, blank] };
    });
    commitDoc({ ...docData, sheets: nextSheets });
  };

  const handleExpandWithAi = async () => {
    setExpanding(true);
    setExpandError(null);
    try {
      const res = await requestDocumentExpansion({
        documentJson: JSON.stringify(docData),
        instruction:
          'Generate 6 comprehensive, deeply researched continuation chapters with multi-paragraph analysis, data tables, and chart metrics so the report grows substantially in depth and page count.',
      });
      if (Array.isArray(res.newSections) && res.newSections.length > 0) {
        commitDoc({
          ...docData,
          sections: [...docData.sections, ...res.newSections],
        });
      }
    } catch (err) {
      setExpandError(err instanceof Error ? err.message : 'Failed to expand document.');
    } finally {
      setExpanding(false);
    }
  };

  const handleValidatedExport = async (
    format: 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'doc' | 'txt'
  ) => {
    if (validationReport && !validationReport.valid) {
      setShowValidation(true);
      return;
    }
    setExportingFormat(format);
    setExpandError(null);
    try {
      if (format === 'pdf') await exportDocumentAsPdf(docData);
      else if (format === 'docx') await exportDocumentAsDocx(docData);
      else if (format === 'pptx') await exportDocumentAsPptx(docData);
      else if (format === 'xlsx') await exportDocumentAsXlsx(docData);
      else if (format === 'doc') exportDocumentAsWordDoc(docData);
      else exportDocumentAsTxt(docData);
    } catch (err) {
      setExpandError(err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 dark:bg-slate-950">
      {/* Primary Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('paper')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md ${
                viewMode === 'paper'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Document
            </button>
            <button
              type="button"
              onClick={() => setViewMode('slides')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md ${
                viewMode === 'slides'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Presentation className="w-3.5 h-3.5" />
              Slides ({slides.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('spreadsheet')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md ${
                viewMode === 'spreadsheet'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Sheets ({sheets.length})
            </button>
          </div>

          <select
            aria-label="Document template preset"
            value={docData.templateKind || 'report'}
            onChange={(e) => applyTemplatePreset(e.target.value as DocumentTemplateKind)}
            className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            {TEMPLATE_PRESETS.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {t.label}
              </option>
            ))}
          </select>

          <span className="hidden xl:inline">
            {docData.sections.length} Sections · ~{estimatedPages} Pages ·{' '}
            {wordCount.toLocaleString()} Words
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowValidation((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
              validationReport?.valid
                ? 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/30'
                : 'border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40'
            }`}
          >
            {validationReport?.valid ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            Validate
          </button>

          {viewMode === 'paper' && (
            <>
              <button
                type="button"
                onClick={addBlankSection}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Section
              </button>
              <button
                type="button"
                onClick={handleExpandWithAi}
                disabled={expanding}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {expanding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {expanding ? 'Expanding...' : 'Expand +6 Chapters'}
              </button>
            </>
          )}

          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('pdf')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('docx')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {exportingFormat === 'docx' ? '...' : 'DOCX'}
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('pptx')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {exportingFormat === 'pptx' ? '...' : 'PPTX'}
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('xlsx')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            XLSX
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('doc')}
            className="px-2 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            .doc
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFormat)}
            onClick={() => void handleValidatedExport('txt')}
            className="px-2 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            TXT
          </button>
        </div>
      </div>

      {showValidation && validationReport && (
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
          <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
            <span>
              Pre-Export Validation ({validationReport.stats.sections} sections ·{' '}
              {validationReport.stats.slides} slides · {validationReport.stats.sheets} sheets)
            </span>
            <span
              className={
                validationReport.valid
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }
            >
              {validationReport.valid ? 'Ready for PDF / DOCX / PPTX / XLSX' : 'Errors found'}
            </span>
          </div>
          {validationReport.issues.length === 0 ? (
            <div className="text-emerald-700 dark:text-emerald-300">
              All structure, table column parity, and metadata checks passed cleanly.
            </div>
          ) : (
            <ul className="space-y-1 text-slate-600 dark:text-slate-300">
              {validationReport.issues.map((iss, idx) => (
                <li
                  key={idx}
                  className={
                    iss.severity === 'error'
                      ? 'text-red-600 dark:text-red-400 font-medium'
                      : 'text-amber-700 dark:text-amber-300'
                  }
                >
                  [{iss.severity.toUpperCase()}] {iss.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {expandError && (
        <div className="px-4 py-2 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900">
          {expandError}
        </div>
      )}

      {/* VIEW 1: Paper Document Canvas */}
      {viewMode === 'paper' && (
        <div className="flex-1 overflow-y-auto p-6 md:p-10">
          <div className="max-w-3xl mx-auto bg-white text-slate-900 border border-slate-200 shadow-sm rounded-lg overflow-hidden">
            <div className="h-2.5" style={{ backgroundColor: accent }} />
            <div className="p-8 md:p-12 space-y-8">
              <header className="pb-8 border-b border-slate-200 space-y-3">
                <div
                  className="text-xs font-semibold tracking-wider uppercase"
                  style={{ color: accent }}
                >
                  {docData.documentType || 'Report'}
                </div>
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
                  {docData.title}
                </h1>
                {docData.subtitle && (
                  <p className="text-base text-slate-600 leading-relaxed">{docData.subtitle}</p>
                )}
                <div className="pt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span>Prepared by {docData.author || 'ForgeWorks Studio'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{docData.date || new Date().toLocaleDateString()}</span>
                </div>
              </header>

              <nav className="pb-6 border-b border-slate-200">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
                  Table of Contents
                </h2>
                <ol className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-sm text-slate-700">
                  {docData.sections.map((sec, idx) => (
                    <li key={sec.id} className="truncate">
                      <a href={`#doc-sec-${sec.id}`} className="hover:underline">
                        {idx + 1}. {sec.heading}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>

              <div className="space-y-10">
                {docData.sections.map((sec, idx) => {
                  const isEditing = editingSectionId === sec.id;
                  return (
                    <section key={sec.id} id={`doc-sec-${sec.id}`} className="group space-y-4">
                      {isEditing ? (
                        <div className="p-4 rounded-lg border border-blue-200 bg-blue-50/40 space-y-3">
                          <input
                            type="text"
                            value={editHeading}
                            onChange={(e) => setEditHeading(e.target.value)}
                            className="w-full px-3 py-1.5 text-sm font-semibold bg-white border border-slate-300 rounded-md text-slate-900"
                          />
                          <textarea
                            rows={6}
                            value={editBody}
                            onChange={(e) => setEditBody(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-800 leading-relaxed"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveEdit(sec.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save Section
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSectionId(null)}
                              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-4">
                            <h2
                              className={`font-bold text-slate-900 ${
                                sec.level === 1 ? 'text-xl' : 'text-lg'
                              }`}
                              style={{ color: sec.level === 1 ? accent : '#0f172a' }}
                            >
                              {idx + 1}. {sec.heading}
                            </h2>
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                              <button
                                type="button"
                                onClick={() => startEdit(sec)}
                                title="Edit section"
                                className="p-1.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteSection(sec.id)}
                                title="Remove section"
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {(sec.paragraphs || []).map((p, pIdx) => (
                            <p key={pIdx} className="text-[15px] text-slate-700 leading-relaxed">
                              {p}
                            </p>
                          ))}

                          {sec.bullets && sec.bullets.length > 0 && (
                            <ul className="list-disc pl-5 space-y-1.5 text-[15px] text-slate-700">
                              {sec.bullets.map((b, bIdx) => (
                                <li key={bIdx}>{b}</li>
                              ))}
                            </ul>
                          )}

                          {sec.callout && (
                            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700">
                              {sec.callout}
                            </div>
                          )}

                          {sec.table && sec.table.headers?.length > 0 && (
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr style={{ backgroundColor: accent }} className="text-white">
                                    {sec.table.headers.map((h, hIdx) => (
                                      <th key={hIdx} className="px-3 py-2 font-semibold">
                                        {h}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                  {(sec.table.rows || []).map((row, rIdx) => (
                                    <tr
                                      key={rIdx}
                                      className={rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}
                                    >
                                      {row.map((cell, cIdx) => (
                                        <td
                                          key={cIdx}
                                          className="px-3 py-2 text-slate-700 tabular-nums"
                                        >
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {sec.chart && sec.chart.values?.length > 0 && (
                            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
                              <div className="text-xs font-semibold text-slate-700">
                                {sec.chart.title} {sec.chart.unit ? `(${sec.chart.unit})` : ''}
                              </div>
                              {renderSvgChart(sec.chart, accent)}
                            </div>
                          )}
                        </>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: Slide Deck Preview & Inline Editor */}
      {viewMode === 'slides' && (
        <div className="flex-1 overflow-y-auto p-6 max-w-4xl mx-auto w-full space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                16:9 Presentation Deck ({slides.length} content slides + Cover)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Edit slide titles, bullets, or speaker notes below, then click PPTX to export native PowerPoint slides.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddSlide}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Slide
            </button>
          </div>

          <div className="space-y-5">
            {slides.map((sl, idx) => (
              <div
                key={sl.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
              >
                <div className="h-1.5" style={{ backgroundColor: accent }} />
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                    <span>SLIDE {idx + 1} · {sl.layout.toUpperCase()}</span>
                  </div>
                  <input
                    type="text"
                    value={sl.title}
                    onChange={(e) => handleUpdateSlide(sl.id, { title: e.target.value })}
                    className="w-full text-base font-bold bg-transparent border-b border-transparent focus:border-blue-500 text-slate-900 dark:text-slate-100 pb-1 focus:outline-none"
                  />
                  {sl.metricCards && sl.metricCards.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {sl.metricCards.map((mc, mIdx) => (
                        <div
                          key={mIdx}
                          className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          <div className="text-[11px] text-slate-500 truncate">{mc.label}</div>
                          <div
                            className="text-sm font-bold tabular-nums mt-0.5"
                            style={{ color: accent }}
                          >
                            {mc.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <textarea
                    rows={Math.max(3, sl.bullets.length)}
                    value={sl.bullets.join('\n')}
                    onChange={(e) =>
                      handleUpdateSlide(sl.id, {
                        bullets: e.target.value.split('\n').filter(Boolean),
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 leading-relaxed"
                    placeholder="One bullet point per line..."
                  />
                  {sl.speakerNotes !== undefined && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Notes: {sl.speakerNotes.slice(0, 180)}
                      {sl.speakerNotes.length > 180 ? '...' : ''}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 3: Spreadsheet Workbook Editor */}
      {viewMode === 'spreadsheet' && (
        <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto w-full space-y-6">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Multi-Sheet Data Workbook ({sheets.length} sheet{sheets.length === 1 ? '' : 's'})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Edit cells inline below and click XLSX to download a multi-sheet Excel workbook.
            </p>
          </div>

          {sheets.map((sh, sIdx) => (
            <div
              key={sh.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {sh.name}
                </span>
                <button
                  type="button"
                  onClick={() => handleAddSheetRow(sIdx)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3 h-3" />
                  Add Row
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                      {sh.columns.map((col, cIdx) => (
                        <th
                          key={cIdx}
                          className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-300 border-r last:border-r-0 border-slate-200 dark:border-slate-800"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {sh.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {sh.columns.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="p-0 border-r last:border-r-0 border-slate-200 dark:border-slate-800"
                          >
                            <input
                              type="text"
                              value={row[cIdx] !== undefined ? String(row[cIdx]) : ''}
                              onChange={(e) =>
                                handleUpdateSheetCell(sIdx, rIdx, cIdx, e.target.value)
                              }
                              className="w-full px-3 py-1.5 text-xs bg-transparent text-slate-800 dark:text-slate-200 tabular-nums focus:outline-none focus:bg-blue-50/40 dark:focus:bg-blue-950/30"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
