import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  StructuredStorefront,
  WebsiteSection,
  WebsiteSectionType,
  WebsiteType,
} from '../../types';
import { createDefaultStorefront, WEBSITE_TYPE_META } from '../../utils/storefrontTemplates';

interface DesignDragDropEditorProps {
  storefront: StructuredStorefront;
  onChangeStorefront: (next: StructuredStorefront) => void;
}

export const DesignDragDropEditor: React.FC<DesignDragDropEditorProps> = ({
  storefront,
  onChangeStorefront,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [newSectionType, setNewSectionType] = useState<WebsiteSectionType>('features');
  const [newSectionTitle, setNewSectionTitle] = useState('');

  const updateTheme = (patch: Partial<StructuredStorefront['theme']>) => {
    onChangeStorefront({
      ...storefront,
      theme: { ...storefront.theme, ...patch },
    });
  };

  const updateSection = (id: string, patch: Partial<WebsiteSection>) => {
    onChangeStorefront({
      ...storefront,
      sections: storefront.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= storefront.sections.length || from === to) return;
    const copy = [...storefront.sections];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    onChangeStorefront({ ...storefront, sections: copy });
  };

  const handleAddSection = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSectionTitle.trim() || `New ${newSectionType} Section`;
    const created: WebsiteSection = {
      id: `sec_${Date.now().toString(36)}`,
      type: newSectionType,
      title,
      subtitle: 'CUSTOM SECTION',
      body: 'Customize this section copy, call-to-action, and ordering directly inside the live storefront studio.',
      ctaLabel: 'Explore Catalog',
      ctaTarget: 'catalog',
      visible: true,
      columns: 3,
      items:
        newSectionType === 'features' || newSectionType === 'testimonials' || newSectionType === 'faq'
          ? [
              {
                id: `item_${Date.now().toString(36)}_1`,
                title: 'Highlight One',
                description: 'Concise supporting detail tailored to your visitors.',
                meta: 'Key Point',
              },
              {
                id: `item_${Date.now().toString(36)}_2`,
                title: 'Highlight Two',
                description: 'Clear benefit or proof point ready for conversion.',
                meta: 'Verified',
              },
            ]
          : undefined,
    };
    onChangeStorefront({
      ...storefront,
      sections: [...storefront.sections, created],
    });
    setNewSectionTitle('');
  };

  const handleApplyTemplatePreset = (siteType: WebsiteType) => {
    const preset = createDefaultStorefront(siteType, {
      brandName: storefront.brandName,
    });
    onChangeStorefront({
      ...storefront,
      siteType,
      theme: preset.theme,
      sections: preset.sections,
    });
  };

  return (
    <div className="h-full overflow-y-auto p-5 sm:p-6 space-y-8 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* 1. Website Archetype & Template Switcher */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Website Template & Industry Preset
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Switch layout archetype while keeping your products, coupons, and orders intact.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {WEBSITE_TYPE_META.map((meta) => {
              const active = storefront.siteType === meta.id;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => handleApplyTemplatePreset(meta.id)}
                  className={`p-2.5 text-left rounded-lg border text-xs transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Drag-and-Drop Section Reorder & Editor */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Drag-and-Drop Page Sections
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Drag section handles or use Up/Down controls to reorder homepage sections live.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {storefront.sections.map((sec, idx) => (
              <div
                key={sec.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) {
                    moveSection(dragIndex, idx);
                    setDragIndex(null);
                  }
                }}
                className={`p-4 rounded-xl border transition-colors space-y-3 ${
                  dragIndex === idx
                    ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <GripVertical className="w-4 h-4 text-slate-400 cursor-grab" />
                    <span className="text-xs font-mono uppercase text-slate-500">{sec.type}</span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sec.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, idx - 1)}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                      title="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === storefront.sections.length - 1}
                      onClick={() => moveSection(idx, idx + 1)}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                      title="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSection(sec.id, { visible: !sec.visible })}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      title={sec.visible ? 'Hide section' : 'Show section'}
                    >
                      {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeStorefront({
                          ...storefront,
                          sections: storefront.sections.filter((s) => s.id !== sec.id),
                        })
                      }
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600"
                      title="Remove section"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <input
                    type="text"
                    value={sec.title}
                    onChange={(e) => updateSection(sec.id, { title: e.target.value })}
                    placeholder="Section heading"
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={sec.subtitle}
                    onChange={(e) => updateSection(sec.id, { subtitle: e.target.value })}
                    placeholder="Eyebrow / subtitle"
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <textarea
                    rows={2}
                    value={sec.body}
                    onChange={(e) => updateSection(sec.id, { body: e.target.value })}
                    placeholder="Section body copy"
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddSection} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <select
              value={newSectionType}
              onChange={(e) => setNewSectionType(e.target.value as WebsiteSectionType)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="features">Features / Highlights Grid</option>
              <option value="story">Brand Story Split</option>
              <option value="testimonials">Customer Testimonials</option>
              <option value="faq">FAQ Accordion / Grid</option>
              <option value="custom">Custom Content Block</option>
            </select>
            <input
              type="text"
              value={newSectionTitle}
              onChange={(e) => setNewSectionTitle(e.target.value)}
              placeholder="New section heading..."
              className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Section
            </button>
          </form>
        </section>

        {/* 3. Theme Colors, Typography & Gallery Layout */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Brand Identity, Colors, Fonts & Gallery Layout
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Brand Name</span>
              <input
                type="text"
                value={storefront.brandName}
                onChange={(e) => onChangeStorefront({ ...storefront, brandName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Primary Brand Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={storefront.theme.primaryColor}
                  onChange={(e) => updateTheme({ primaryColor: e.target.value })}
                  className="h-9 w-12 rounded border border-slate-200 cursor-pointer"
                />
                <input
                  type="text"
                  value={storefront.theme.primaryColor}
                  onChange={(e) => updateTheme({ primaryColor: e.target.value })}
                  className="flex-1 px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Accent Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={storefront.theme.accentColor}
                  onChange={(e) => updateTheme({ accentColor: e.target.value })}
                  className="h-9 w-12 rounded border border-slate-200 cursor-pointer"
                />
                <input
                  type="text"
                  value={storefront.theme.accentColor}
                  onChange={(e) => updateTheme({ accentColor: e.target.value })}
                  className="flex-1 px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Display Font</span>
              <select
                value={storefront.theme.displayFont}
                onChange={(e) => updateTheme({ displayFont: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                <option value="Playfair Display">Playfair Display (Editorial Serif)</option>
                <option value="Space Grotesk">Space Grotesk (Tech Geometric)</option>
                <option value="Instrument Serif">Instrument Serif</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Body Font</span>
              <select
                value={storefront.theme.bodyFont}
                onChange={(e) => updateTheme({ bodyFont: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Inter">Inter</option>
                <option value="DM Sans">DM Sans</option>
                <option value="IBM Plex Sans">IBM Plex Sans</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Product Gallery Layout</span>
              <select
                value={storefront.theme.galleryLayout}
                onChange={(e) =>
                  updateTheme({
                    galleryLayout: e.target.value as StructuredStorefront['theme']['galleryLayout'],
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="grid-3">3-Column Balanced Grid</option>
                <option value="grid-4">4-Column Compact Catalog</option>
                <option value="editorial">2-Column Editorial Lookbook</option>
              </select>
            </label>
          </div>
        </section>

        {/* 4. Navigation Menu Customizer */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Navigation Menu Labels
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {storefront.navigation.map((nav, idx) => (
              <div key={nav.page} className="space-y-1">
                <span className="text-[11px] font-mono text-slate-400">/{nav.page}</span>
                <input
                  type="text"
                  value={nav.label}
                  onChange={(e) => {
                    const nextNav = storefront.navigation.map((item, i) =>
                      i === idx ? { ...item, label: e.target.value } : item
                    );
                    onChangeStorefront({ ...storefront, navigation: nextNav });
                  }}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
