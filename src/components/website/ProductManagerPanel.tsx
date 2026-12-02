import React, { useRef, useState } from 'react';
import {
  Edit3,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AiModelId, ProductVariation, StoreProduct, StructuredStorefront } from '../../types';
import { requestAiProductGeneration } from '../../services/aiClient';
import {
  compressImageFileToDataUrl,
  resolveStorefrontImage,
  STUDIO_IMAGE_GALLERY,
} from '../../utils/storefrontAssets';
import { MAX_PROMPT_CHARS } from '../../utils/promptLimits';
import { PromptCounterBar } from '../PromptCounterBar';

interface ProductManagerPanelProps {
  storefront: StructuredStorefront;
  preferredModel?: AiModelId;
  onSaveProduct: (product: StoreProduct, isNew: boolean) => Promise<void> | void;
  onDeleteProduct: (productId: string) => Promise<void> | void;
}

function emptyProduct(): StoreProduct {
  const ts = Date.now().toString(36);
  return {
    id: `prod_${ts}`,
    title: '',
    slug: '',
    description: '',
    category: 'Apparel',
    price: 89,
    discountPrice: null,
    stock: 25,
    sku: `SKU-${ts.toUpperCase()}`,
    featured: false,
    rating: 4.8,
    reviewCount: 0,
    variations: [{ name: 'Size', options: ['S', 'M', 'L', 'XL'] }],
    imageUrl: STUDIO_IMAGE_GALLERY[0].url,
    seoTitle: '',
    seoDescription: '',
    seoKeywords: '',
  };
}

export const ProductManagerPanel: React.FC<ProductManagerPanelProps> = ({
  storefront,
  preferredModel,
  onSaveProduct,
  onDeleteProduct,
}) => {
  const [search, setSearch] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [editing, setEditing] = useState<StoreProduct | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [newVarName, setNewVarName] = useState('');
  const [newVarOptions, setNewVarOptions] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sym = storefront.storeConfig.currencySymbol || '$';

  const filtered = storefront.products.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q)
    );
  });

  const isAiPromptOverLimit = aiPrompt.length > MAX_PROMPT_CHARS;

  const handleGenerateAiProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiBusy) return;
    if (isAiPromptOverLimit) {
      setAiError(
        `Product prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character limit (${aiPrompt.length.toLocaleString('en-US')} characters).`
      );
      return;
    }
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await requestAiProductGeneration({
        prompt: aiPrompt.trim(),
        storeContext: `${storefront.brandName} (${storefront.siteType})`,
        currency: storefront.storeConfig.currency,
        model: preferredModel,
      });

      const generated: StoreProduct = {
        id: `prod_${Date.now().toString(36)}`,
        title: res.title,
        slug: res.slug,
        description: res.description,
        category: res.category,
        price: Number(res.price || 79),
        discountPrice:
          res.discountPrice && res.discountPrice > 0 && res.discountPrice < res.price
            ? Number(res.discountPrice)
            : null,
        stock: Math.max(1, Number(res.stock || 20)),
        sku: res.sku || `SKU-${Date.now().toString(36).toUpperCase()}`,
        featured: Boolean(res.featured),
        rating: 4.9,
        reviewCount: 0,
        variations: Array.isArray(res.variations) ? res.variations : [],
        imageUrl: resolveStorefrontImage(res.suggestedImageKey),
        imageSvg: res.imageSvg,
        seoTitle: res.seoTitle,
        seoDescription: res.seoDescription,
        seoKeywords: res.seoKeywords,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setEditing(generated);
      setIsNew(true);
      setAiPrompt('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI product generation failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleUploadProductImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setEditing({ ...editing, imageUrl: dataUrl });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to process image upload.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddVariation = () => {
    if (!editing || !newVarName.trim() || !newVarOptions.trim()) return;
    const opts = newVarOptions
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (opts.length === 0) return;
    const nextVars: ProductVariation[] = [
      ...editing.variations,
      { name: newVarName.trim(), options: opts },
    ];
    setEditing({ ...editing, variations: nextVars });
    setNewVarName('');
    setNewVarOptions('');
  };

  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.title.trim()) return;
    const slug =
      editing.slug.trim() ||
      editing.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    await onSaveProduct(
      {
        ...editing,
        slug,
        seoTitle: editing.seoTitle.trim() || editing.title.trim(),
        seoDescription: editing.seoDescription.trim() || editing.description.slice(0, 155),
        updatedAt: new Date().toISOString(),
      },
      isNew
    );
    setEditing(null);
  };

  return (
    <div className="h-full overflow-y-auto p-5 sm:p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* AI Product Generator Bar */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                AI Product Generator
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Describe any item and AI generates title, description, category, pricing, variations, studio visual, and SEO metadata.
              </p>
            </div>
          </div>

          <form onSubmit={handleGenerateAiProduct} className="space-y-2">
            <div className="flex flex-wrap items-start gap-2">
              <textarea
                rows={2}
                value={aiPrompt}
                onChange={(e) => {
                  setAiPrompt(e.target.value);
                  if (aiError) setAiError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleGenerateAiProduct(e);
                  }
                }}
                placeholder='e.g. "Heavyweight organic cotton hoodie in forest green with embroidered crest" (Shift+Enter for new line, up to 100,000 chars)'
                className={`flex-1 min-w-[240px] px-3 py-2 text-xs rounded-lg border bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-y min-h-[48px] max-h-40 focus:outline-none ${
                  isAiPromptOverLimit
                    ? 'border-red-400 focus:border-red-500'
                    : 'border-slate-200 dark:border-slate-700 focus:border-blue-500'
                }`}
              />
              <button
                type="submit"
                disabled={!aiPrompt.trim() || isAiPromptOverLimit || aiBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                {aiBusy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Generate Product Draft
                  </>
                )}
              </button>
            </div>
            <PromptCounterBar value={aiPrompt} compact />
          </form>

          {aiError && <p className="text-xs text-rose-600">{aiError}</p>}
        </section>

        {/* Product List & Toolbar */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Product Catalog ({storefront.products.length})
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search SKU or title..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-48"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditing(emptyProduct());
                  setIsNew(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Product
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Product</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">Stock</th>
                  <th className="py-2.5 px-4 font-medium">Variations</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-3">
                        <img
                          src={resolveStorefrontImage(p.imageUrl)}
                          alt={p.title}
                          className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
                        />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {p.title}
                            {p.featured && (
                              <span className="ml-2 text-[10px] font-mono text-amber-600">
                                FEATURED
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">{p.sku}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{p.category}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sym}
                        {(p.discountPrice && p.discountPrice > 0 ? p.discountPrice : p.price).toFixed(2)}
                      </span>
                      {p.discountPrice && p.discountPrice > 0 && (
                        <div className="text-[11px] line-through text-slate-400">
                          {sym}
                          {p.price.toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      <span
                        className={
                          p.stock <= 5
                            ? 'text-amber-600 font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {p.stock}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {p.variations.map((v) => `${v.name} (${v.options.length})`).join(', ') || 'None'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(p);
                            setIsNew(false);
                          }}
                          className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Edit product"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProduct(p.id)}
                          className="p-1.5 rounded text-slate-500 hover:text-red-600"
                          title="Delete product"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Product Edit / Create Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSubmitEdit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isNew ? 'Add Product' : `Edit ${editing.title}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium">Product Title</span>
                <input
                  type="text"
                  required
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium">Category</span>
                <input
                  type="text"
                  required
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium">SKU</span>
                <input
                  type="text"
                  required
                  value={editing.sku}
                  onChange={(e) => setEditing({ ...editing, sku: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium">Regular Price ({storefront.storeConfig.currency})</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={editing.price}
                  onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium">Discount Price (optional)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editing.discountPrice ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      discountPrice: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium">Stock Quantity</span>
                <input
                  type="number"
                  min={0}
                  required
                  value={editing.stock}
                  onChange={(e) => setEditing({ ...editing, stock: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  checked={editing.featured}
                  onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
                />
                <span className="font-medium">Feature on Homepage</span>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium">Description</span>
                <textarea
                  rows={3}
                  required
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>

            {/* Product Image Upload + Studio Picker */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Product Image</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Upload Custom Image
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadProductImage}
                  className="hidden"
                />
              </div>

              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                <img
                  src={resolveStorefrontImage(editing.imageUrl)}
                  alt="Selected preview"
                  className="w-16 h-12 rounded-lg object-cover border-2 border-blue-600 shrink-0"
                />
                {STUDIO_IMAGE_GALLERY.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setEditing({ ...editing, imageUrl: opt.url })}
                    className={`w-16 h-12 rounded-lg overflow-hidden border shrink-0 ${
                      editing.imageUrl === opt.url ? 'border-blue-600 ring-2 ring-blue-500/30' : 'border-slate-200'
                    }`}
                    title={opt.label}
                  >
                    <img src={opt.url} alt={opt.label} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>

            {/* Variations Builder */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="font-semibold">Product Variations (Size, Color, etc.)</span>
              {editing.variations.map((v, idx) => (
                <div
                  key={`${v.name}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                >
                  <span>
                    <strong>{v.name}:</strong> {v.options.join(', ')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        variations: editing.variations.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newVarName}
                  onChange={(e) => setNewVarName(e.target.value)}
                  placeholder="Option name (e.g. Color)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  value={newVarOptions}
                  onChange={(e) => setNewVarOptions(e.target.value)}
                  placeholder="Comma-separated values (e.g. Black, Sand)"
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={handleAddVariation}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
                >
                  Add Variation
                </button>
              </div>
            </div>

            {/* SEO Metadata */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="font-semibold">SEO Metadata</span>
              <input
                type="text"
                value={editing.seoTitle}
                onChange={(e) => setEditing({ ...editing, seoTitle: e.target.value })}
                placeholder="SEO Meta Title"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={editing.seoDescription}
                onChange={(e) => setEditing({ ...editing, seoDescription: e.target.value })}
                placeholder="SEO Meta Description (<= 155 chars)"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={editing.seoKeywords}
                onChange={(e) => setEditing({ ...editing, seoKeywords: e.target.value })}
                placeholder="SEO Keywords (comma-separated)"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
