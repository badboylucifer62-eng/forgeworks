import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DesignAssetItem,
  DesignRasterAsset,
  ProjectFile,
  RasterArtboardPreset,
  RasterAspectRatio,
  StructuredDesignSystem,
} from '../types';
import { exportSvgAsFile, exportSvgAsPng } from '../utils/exportUtils';
import {
  requestDesignRegeneration,
  requestImageEdit,
  requestImageGeneration,
} from '../services/aiClient';
import { uploadProjectDataUrlAsset } from '../services/storageService';
import { PromptCounterBar } from './PromptCounterBar';
import { MAX_PROMPT_CHARS } from '../utils/promptLimits';

interface DesignStudioProps {
  files: ProjectFile[];
  onUpdateDesignSystem: (newDesignJson: string, updatedAsset?: DesignAssetItem) => void;
  userId?: string;
  projectId?: string;
}

const ARTBOARD_PRESETS: Array<{ id: RasterArtboardPreset; label: string; hint: string }> = [
  { id: 'poster', label: 'Poster', hint: 'Editorial poster & typography layout' },
  { id: 'social', label: 'Social Media', hint: 'Campaign square or story graphic' },
  { id: 'ui_mockup', label: 'UI/UX Mockup', hint: 'High-craft product interface showcase' },
  { id: 'hero', label: 'Hero Banner', hint: 'Website hero backdrop visual' },
  { id: 'product', label: 'Product Shot', hint: 'Studio-lit product photography' },
];

const ASPECT_RATIOS: RasterAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];

function parseDesignSystem(files: ProjectFile[]): StructuredDesignSystem | null {
  const jsonFile =
    files.find((f) => f.path.endsWith('design-system.json')) ||
    files.find((f) => f.path.endsWith('.json'));
  if (!jsonFile) return null;
  try {
    const parsed = JSON.parse(jsonFile.content) as StructuredDesignSystem;
    if (!parsed || !Array.isArray(parsed.palette) || !Array.isArray(parsed.assets)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export const DesignStudio: React.FC<DesignStudioProps> = ({
  files,
  onUpdateDesignSystem,
  userId,
  projectId,
}) => {
  const design = useMemo(() => parseDesignSystem(files), [files]);
  const [studioMode, setStudioMode] = useState<'vector' | 'raster'>('vector');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [regenTarget, setRegenTarget] = useState<string | null>(null);
  const [directionInput, setDirectionInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Raster studio state
  const [artboardPreset, setArtboardPreset] = useState<RasterArtboardPreset>('hero');
  const [aspectRatio, setAspectRatio] = useState<RasterAspectRatio>('16:9');
  const [qualityTier, setQualityTier] = useState<'standard' | 'high'>('standard');
  const [imageSize, setImageSize] = useState<'1K' | '2K'>('1K');
  const [rasterPrompt, setRasterPrompt] = useState('');
  const [referenceImage, setReferenceImage] = useState<{
    name: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const [generatingRaster, setGeneratingRaster] = useState(false);
  const [uploadingAssetId, setUploadingAssetId] = useState<string | null>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  if (!design) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <Palette className="w-8 h-8 text-slate-400 mb-3" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Design system unavailable
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">
          No valid design-system.json file was found. Switch to Code Editor to inspect or repair the JSON structure.
        </p>
      </div>
    );
  }

  const rasterAssets = design.rasterAssets || [];

  const copyHex = (hex: string) => {
    navigator.clipboard.writeText(hex);
    setCopiedHex(hex);
    setTimeout(() => setCopiedHex(null), 1500);
  };

  const handleRegenerate = async (targetType: 'palette' | 'asset', assetId?: string) => {
    if (directionInput.length > MAX_PROMPT_CHARS) {
      setErrorMsg(
        `Design direction exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character limit by ${(
          directionInput.length - MAX_PROMPT_CHARS
        ).toLocaleString('en-US')} characters.`
      );
      return;
    }
    const key = targetType === 'palette' ? 'palette' : assetId || 'asset';
    setRegenTarget(key);
    setErrorMsg(null);
    try {
      const res = await requestDesignRegeneration({
        designJson: JSON.stringify(design),
        targetType,
        assetId,
        direction: directionInput.trim() || undefined,
      });

      if (targetType === 'palette' && Array.isArray(res.palette)) {
        const next = { ...design, palette: res.palette };
        onUpdateDesignSystem(JSON.stringify(next, null, 2));
      } else if (targetType === 'asset' && res.asset) {
        const nextAssets = design.assets.map((a) =>
          a.id === assetId ? { ...res.asset!, id: a.id, filePath: a.filePath } : a
        );
        const next = { ...design, assets: nextAssets };
        onUpdateDesignSystem(JSON.stringify(next, null, 2), {
          ...res.asset,
          id: assetId || res.asset.id,
          filePath: design.assets.find((a) => a.id === assetId)?.filePath || res.asset.filePath,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to regenerate design element.');
    } finally {
      setRegenTarget(null);
    }
  };

  const handleReferenceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Reference image must be PNG, JPEG, or WebP.');
      e.target.value = '';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('Reference image must be 4MB or smaller.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReferenceImage({ name: file.name, mimeType: file.type, dataUrl: reader.result });
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerateRaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rasterPrompt.trim() || generatingRaster) return;
    setGeneratingRaster(true);
    setErrorMsg(null);
    const presetMeta = ARTBOARD_PRESETS.find((p) => p.id === artboardPreset);
    const paletteHint = design.palette.map((c) => `${c.name} (${c.hex})`).join(', ');
    const fullPrompt = `${presetMeta?.label || 'Artboard'} for "${design.brandName}" (${design.styleDirection}). Brand palette: ${paletteHint}. User brief: ${rasterPrompt.trim()}`;

    try {
      const result = referenceImage
        ? await requestImageEdit({
            prompt: fullPrompt,
            referenceImageBase64: referenceImage.dataUrl,
            mimeType: referenceImage.mimeType,
            aspectRatio,
            quality: qualityTier,
            imageSize: qualityTier === 'high' ? imageSize : '1K',
          })
        : await requestImageGeneration({
            prompt: fullPrompt,
            aspectRatio,
            quality: qualityTier,
            imageSize: qualityTier === 'high' ? imageSize : '1K',
          });

      const newAsset: DesignRasterAsset = {
        id: `raster_${Date.now().toString(36)}`,
        name: `${presetMeta?.label || 'Graphic'} · ${rasterPrompt.trim().slice(0, 36)}`,
        artboardPreset,
        aspectRatio,
        imageSize: qualityTier === 'high' ? imageSize : '1K',
        modelUsed: result.modelUsed,
        prompt: rasterPrompt.trim(),
        dataUrl: result.dataUrl,
        createdAt: new Date().toISOString(),
      };

      const nextDesign: StructuredDesignSystem = {
        ...design,
        rasterAssets: [newAsset, ...rasterAssets].slice(0, 12),
      };
      onUpdateDesignSystem(JSON.stringify(nextDesign, null, 2));
      setRasterPrompt('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setGeneratingRaster(false);
    }
  };

  const handleDownloadRaster = (asset: DesignRasterAsset) => {
    const a = document.createElement('a');
    a.href = asset.dataUrl;
    a.download = `${asset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleUploadRasterToCloud = async (asset: DesignRasterAsset) => {
    if (!userId || !projectId) {
      setErrorMsg('Sign in with Google/Firebase to upload assets to Cloud Storage.');
      return;
    }
    setUploadingAssetId(asset.id);
    setErrorMsg(null);
    try {
      const uploaded = await uploadProjectDataUrlAsset({
        uid: userId,
        projectId,
        name: `${asset.id}.png`,
        dataUrl: asset.dataUrl,
      });
      const nextDesign: StructuredDesignSystem = {
        ...design,
        rasterAssets: rasterAssets.map((r) =>
          r.id === asset.id ? { ...r, storageUrl: uploaded.downloadUrl } : r
        ),
      };
      onUpdateDesignSystem(JSON.stringify(nextDesign, null, 2));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload asset to Firebase Storage.');
    } finally {
      setUploadingAssetId(null);
    }
  };

  const handleDeleteRaster = (assetId: string) => {
    const nextDesign: StructuredDesignSystem = {
      ...design,
      rasterAssets: rasterAssets.filter((r) => r.id !== assetId),
    };
    onUpdateDesignSystem(JSON.stringify(nextDesign, null, 2));
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 space-y-8">
      {/* Studio Header + Mode Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Brand Identity & Visual Asset Studio · {design.styleDirection}
          </p>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {design.brandName}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Display: {design.displayFont} · Body: {design.bodyFont}
            </span>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setStudioMode('vector')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md ${
                  studioMode === 'vector'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Vector SVG ({design.assets.length})
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('raster')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md ${
                  studioMode === 'raster'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Gemini Raster Studio ({rasterAssets.length})
              </button>
            </div>
          </div>
        </div>

        {studioMode === 'vector' && (
          <div className="flex flex-col items-end gap-1 w-full md:w-80">
            <textarea
              rows={1}
              value={directionInput}
              onChange={(e) => {
                setDirectionInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Optional design direction (supports multiline notes)"
              className={`w-full px-3 py-1.5 text-xs rounded-md bg-white dark:bg-slate-900 border text-slate-900 dark:text-slate-100 resize-y min-h-[34px] max-h-32 ${
                directionInput.length > MAX_PROMPT_CHARS
                  ? 'border-red-400 dark:border-red-600'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            />
            <div className="w-full">
              <PromptCounterBar value={directionInput} compact showIdleCounter={false} />
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Color Tokens (Always Accessible) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Color Palette
          </h3>
          <button
            type="button"
            onClick={() => handleRegenerate('palette')}
            disabled={regenTarget !== null}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 disabled:opacity-50"
          >
            {regenTarget === 'palette' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Regenerate Palette
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {design.palette.map((color, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => copyHex(color.hex)}
              className="text-left rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="h-16 w-full" style={{ backgroundColor: color.hex }} />
              <div className="p-2.5 space-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {color.name}
                  </span>
                  {copiedHex === color.hex ? (
                    <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {color.hex}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {color.role}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {studioMode === 'vector' ? (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Generated Vector Assets
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {design.assets.map((asset) => (
              <div
                key={asset.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {asset.name}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {asset.kind.replace('_', ' ')} · {asset.filePath}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRegenerate('asset', asset.id)}
                      disabled={regenTarget !== null}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      {regenTarget === asset.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportSvgAsFile(asset.svg, asset.name.toLowerCase().replace(/\s+/g, '-'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3 h-3" />
                      SVG
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportSvgAsPng(asset.svg, asset.name.toLowerCase().replace(/\s+/g, '-'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
                    >
                      PNG
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-56 p-6 flex items-center justify-center bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px]">
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(asset.svg)}`}
                    alt={asset.name}
                    className="max-w-full max-h-60 object-contain"
                  />
                </div>

                <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  {asset.description}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="space-y-6">
          {/* Gemini Raster Generator & Image-to-Image Editor */}
          <form
            onSubmit={handleGenerateRaster}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI Raster Image & Artboard Generator
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Generate posters, social graphics, UI mockups, and studio product visuals or upload a reference image for image-to-image editing.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Artboard Preset</span>
                <select
                  value={artboardPreset}
                  onChange={(e) => setArtboardPreset(e.target.value as RasterArtboardPreset)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {ARTBOARD_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} — {p.hint}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Aspect Ratio</span>
                <div className="flex items-center gap-1">
                  {ASPECT_RATIOS.map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => setAspectRatio(ar)}
                      className={`flex-1 py-1.5 rounded-md border font-mono text-[11px] ${
                        aspectRatio === ar
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {ar}
                    </button>
                  ))}
                </div>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Model & Resolution</span>
                <div className="flex items-center gap-2">
                  <select
                    value={qualityTier}
                    onChange={(e) => setQualityTier(e.target.value as 'standard' | 'high')}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="standard">Flash Lite Image (Fast)</option>
                    <option value="high">Nano Banana 2.1 (Pro)</option>
                  </select>
                  {qualityTier === 'high' && (
                    <select
                      value={imageSize}
                      onChange={(e) => setImageSize(e.target.value as '1K' | '2K')}
                      className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    >
                      <option value="1K">1K</option>
                      <option value="2K">2K</option>
                    </select>
                  )}
                </div>
              </label>
            </div>

            <div className="space-y-2">
              <textarea
                rows={3}
                value={rasterPrompt}
                onChange={(e) => setRasterPrompt(e.target.value)}
                placeholder="Describe the graphic, poster typography, lighting, camera angle, or edit instruction..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <input
                    ref={refInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleReferenceFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => refInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {referenceImage ? `Ref: ${referenceImage.name}` : 'Upload Reference Image (Edit)'}
                  </button>
                  {referenceImage && (
                    <button
                      type="button"
                      onClick={() => setReferenceImage(null)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Clear ref
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!rasterPrompt.trim() || generatingRaster}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {generatingRaster ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {generatingRaster
                    ? 'Rendering...'
                    : referenceImage
                      ? 'Edit Image with Gemini'
                      : 'Generate Image'}
                </button>
              </div>
            </div>
          </form>

          {/* Generated Raster Artboard Gallery */}
          {rasterAssets.length === 0 ? (
            <div className="p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center text-xs text-slate-500 dark:text-slate-400">
              No raster artboards generated yet. Use the form above to generate high-resolution graphics or edit an uploaded reference image.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {rasterAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
                >
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {asset.name}
                      </h4>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {asset.artboardPreset} · {asset.aspectRatio} · {asset.modelUsed}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadRaster(asset)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Download className="w-3 h-3" />
                        PNG
                      </button>
                      {userId && projectId && !asset.storageUrl && (
                        <button
                          type="button"
                          disabled={uploadingAssetId === asset.id}
                          onClick={() => void handleUploadRasterToCloud(asset)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {uploadingAssetId === asset.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <CloudUpload className="w-3 h-3" />
                          )}
                          Cloud
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRaster(asset.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600"
                        title="Delete image"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center min-h-60">
                    <img
                      src={asset.storageUrl || asset.dataUrl}
                      alt={asset.name}
                      className="max-w-full max-h-80 rounded object-contain"
                    />
                  </div>

                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span className="truncate">{asset.prompt}</span>
                    {asset.storageUrl && (
                      <a
                        href={asset.storageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                      >
                        CDN URL
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
