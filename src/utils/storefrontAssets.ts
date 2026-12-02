import heroFashionImg from '../assets/images/store_hero_fashion_1795856222246.jpg';
import heroWorkspaceImg from '../assets/images/store_workspace_tech_1795856226008.jpg';
import jacketImg from '../assets/images/product_apparel_jacket_1795856223452.jpg';
import sneakerImg from '../assets/images/product_footwear_sneaker_1795856223256.jpg';
import watchImg from '../assets/images/product_accessories_watch_1795856223192.jpg';
import skincareImg from '../assets/images/product_skincare_bottle_1795856224293.jpg';
import ecommerceTemplateImg from '../assets/images/template_ecommerce_web_1795789909997.jpg';

export type StudioImageKey =
  | 'jacket'
  | 'sneaker'
  | 'watch'
  | 'skincare'
  | 'fashion_hero'
  | 'workspace'
  | 'ecommerce';

export const STUDIO_IMAGE_MAP: Record<StudioImageKey, string> = {
  jacket: jacketImg,
  sneaker: sneakerImg,
  watch: watchImg,
  skincare: skincareImg,
  fashion_hero: heroFashionImg,
  workspace: heroWorkspaceImg,
  ecommerce: ecommerceTemplateImg,
};

export interface StudioGalleryOption {
  key: StudioImageKey;
  label: string;
  category: string;
  url: string;
}

export const STUDIO_IMAGE_GALLERY: StudioGalleryOption[] = [
  { key: 'jacket', label: 'Tailored Wool Overshirt', category: 'Apparel', url: jacketImg },
  { key: 'sneaker', label: 'Minimalist Leather Sneaker', category: 'Footwear', url: sneakerImg },
  { key: 'watch', label: 'Brushed Steel Chronograph', category: 'Accessories', url: watchImg },
  { key: 'skincare', label: 'Botanical Amber Serum', category: 'Beauty & Care', url: skincareImg },
  { key: 'fashion_hero', label: 'Boutique Showroom', category: 'Fashion Hero', url: heroFashionImg },
  { key: 'workspace', label: 'Modern Studio Desk', category: 'Tech & SaaS', url: heroWorkspaceImg },
  { key: 'ecommerce', label: 'Curated Interior Goods', category: 'Home & Lifestyle', url: ecommerceTemplateImg },
];

export function resolveStorefrontImage(keyOrUrl?: string, fallback: StudioImageKey = 'jacket'): string {
  if (!keyOrUrl || !keyOrUrl.trim()) {
    return STUDIO_IMAGE_MAP[fallback];
  }
  const trimmed = keyOrUrl.trim();
  const lower = trimmed.toLowerCase();

  if (lower in STUDIO_IMAGE_MAP) {
    return STUDIO_IMAGE_MAP[lower as StudioImageKey];
  }
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  if (lower.includes('jacket') || lower.includes('coat') || lower.includes('shirt') || lower.includes('apparel') || lower.includes('cloth') || lower.includes('hoodie') || lower.includes('dress')) {
    return jacketImg;
  }
  if (lower.includes('sneaker') || lower.includes('shoe') || lower.includes('boot') || lower.includes('footwear')) {
    return sneakerImg;
  }
  if (lower.includes('watch') || lower.includes('chronograph') || lower.includes('clock') || lower.includes('accessor')) {
    return watchImg;
  }
  if (lower.includes('serum') || lower.includes('skincare') || lower.includes('bottle') || lower.includes('cosmetic') || lower.includes('coffee') || lower.includes('oil')) {
    return skincareImg;
  }
  if (lower.includes('fashion') || lower.includes('boutique') || lower.includes('showroom')) {
    return heroFashionImg;
  }
  if (lower.includes('workspace') || lower.includes('saas') || lower.includes('agency') || lower.includes('tech') || lower.includes('laptop')) {
    return heroWorkspaceImg;
  }
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  if (trimmed.startsWith('/src/assets/images/')) {
    if (lower.includes('store_hero_fashion')) return heroFashionImg;
    if (lower.includes('store_workspace_tech')) return heroWorkspaceImg;
    if (lower.includes('product_apparel_jacket')) return jacketImg;
    if (lower.includes('product_footwear_sneaker')) return sneakerImg;
    if (lower.includes('product_accessories_watch')) return watchImg;
    if (lower.includes('product_skincare_bottle')) return skincareImg;
    if (lower.includes('template_ecommerce_web')) return ecommerceTemplateImg;
  }
  return STUDIO_IMAGE_MAP[fallback];
}

export async function compressImageFileToDataUrl(
  file: File,
  maxWidth = 720,
  quality = 0.78
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') return rawDataUrl;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported image format.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, maxWidth / Math.max(1, img.width));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, width, height);

  let q = quality;
  let result = canvas.toDataURL('image/jpeg', q);
  while (result.length > 95_000 && q > 0.35) {
    q -= 0.1;
    result = canvas.toDataURL('image/jpeg', q);
  }
  return result;
}
