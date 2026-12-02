import type {
  StoreCoupon,
  StoreProduct,
  StoreReview,
  StoreTheme,
  StructuredStorefront,
  WebsiteSection,
  WebsiteType,
} from '../types';
import { resolveStorefrontImage, STUDIO_IMAGE_MAP } from './storefrontAssets';

export interface WebsiteTypeMeta {
  id: WebsiteType;
  label: string;
  tagline: string;
  defaultPrompt: string;
  primaryColor: string;
  accentColor: string;
  heroImageKey: 'fashion_hero' | 'workspace' | 'ecommerce';
}

export const WEBSITE_TYPE_META: WebsiteTypeMeta[] = [
  {
    id: 'ecommerce',
    label: 'E-commerce Store',
    tagline: 'Multi-page online shop with catalog, variants, cart, coupons & checkout',
    defaultPrompt: 'Create an online clothing store with minimalist menswear and womenswear, size and color variants, cart drawer, checkout, customer login, and admin dashboard.',
    primaryColor: '#0F172A',
    accentColor: '#B45309',
    heroImageKey: 'fashion_hero',
  },
  {
    id: 'business',
    label: 'Business Website',
    tagline: 'Corporate advisory & service packages with client bookings & invoicing',
    defaultPrompt: 'Build a modern business consulting website with service packages, case studies, consultation booking catalog, client portal, and contact page.',
    primaryColor: '#0F172A',
    accentColor: '#1D4ED8',
    heroImageKey: 'workspace',
  },
  {
    id: 'saas',
    label: 'SaaS Website',
    tagline: 'Software product showcase with subscription tiers, feature matrix & docs',
    defaultPrompt: 'Create a B2B SaaS website for an analytics platform with interactive pricing plans, product add-ons, customer testimonials, and login portal.',
    primaryColor: '#111827',
    accentColor: '#2563EB',
    heroImageKey: 'workspace',
  },
  {
    id: 'portfolio',
    label: 'Portfolio Website',
    tagline: 'Creative showcase with project commissions, prints & studio inquiries',
    defaultPrompt: 'Create a minimalist creative director and industrial design portfolio website with curated works, limited edition design prints store, and booking inquiry form.',
    primaryColor: '#18181B',
    accentColor: '#0D9488',
    heroImageKey: 'ecommerce',
  },
  {
    id: 'educational',
    label: 'Educational Platform',
    tagline: 'Online courses, cohort enrollments, curriculum modules & student portal',
    defaultPrompt: 'Build an online academy and educational website offering design, coding, and AI engineering courses with enrollment cart, instructor reviews, and student portal.',
    primaryColor: '#0F172A',
    accentColor: '#0369A1',
    heroImageKey: 'workspace',
  },
  {
    id: 'blog',
    label: 'Blog & Publication',
    tagline: 'Editorial magazine with articles, paid memberships & digital issues',
    defaultPrompt: 'Create an independent architecture and culture editorial blog website with featured essays, digital print issues store, member login, and newsletter.',
    primaryColor: '#1C1917',
    accentColor: '#B91C1C',
    heroImageKey: 'ecommerce',
  },
  {
    id: 'landing',
    label: 'Landing Page',
    tagline: 'High-conversion product launch page with pre-order tiers & FAQ',
    defaultPrompt: 'Create a high-converting hardware product launch landing page with flagship pre-order bundles, technical specs, social proof, and checkout.',
    primaryColor: '#09090B',
    accentColor: '#4F46E5',
    heroImageKey: 'workspace',
  },
  {
    id: 'restaurant',
    label: 'Restaurant & Bistro',
    tagline: 'Seasonal menu, table reservations, online ordering & gift cards',
    defaultPrompt: 'Create an artisan bistro and specialty coffee restaurant website with online ordering menu, dietary filters, merchandise, table reservations, and checkout.',
    primaryColor: '#1C1917',
    accentColor: '#9A3412',
    heroImageKey: 'ecommerce',
  },
  {
    id: 'agency',
    label: 'Agency Website',
    tagline: 'Digital brand & product agency with fixed-scope retainers & briefs',
    defaultPrompt: 'Create a boutique digital design and engineering agency website with productized sprint packages, client work showcase, testimonials, and project intake.',
    primaryColor: '#0F172A',
    accentColor: '#0F766E',
    heroImageKey: 'workspace',
  },
  {
    id: 'marketplace',
    label: 'Marketplace Website',
    tagline: 'Multi-vendor curated marketplace with category filtering & cart',
    defaultPrompt: 'Create a curated multi-brand lifestyle marketplace featuring apparel, footwear, watches, and skincare with search, multi-category filtering, wishlist, and checkout.',
    primaryColor: '#111827',
    accentColor: '#7C2D12',
    heroImageKey: 'fashion_hero',
  },
];

function makeSampleProducts(siteType: WebsiteType): StoreProduct[] {
  const now = new Date().toISOString();
  if (siteType === 'ecommerce' || siteType === 'marketplace') {
    return [
      {
        id: 'prod_wool_overshirt',
        title: 'Atelier Wool Twill Overshirt',
        slug: 'atelier-wool-twill-overshirt',
        description:
          'Tailored Italian wool-blend overshirt featuring horn buttons, felled seams, and a relaxed architectural drape suited for three-season layering.',
        category: 'Outerwear',
        price: 185,
        discountPrice: 148,
        stock: 28,
        sku: 'ATL-OW-101',
        featured: true,
        rating: 4.9,
        reviewCount: 42,
        variations: [
          { name: 'Size', options: ['S', 'M', 'L', 'XL'] },
          { name: 'Color', options: ['Camel', 'Charcoal', 'Slate'] },
        ],
        imageUrl: STUDIO_IMAGE_MAP.jacket,
        seoTitle: 'Atelier Wool Twill Overshirt | Tailored Outerwear',
        seoDescription: 'Shop the Atelier Wool Twill Overshirt crafted from Italian wool blend in Camel, Charcoal, and Slate.',
        seoKeywords: 'wool overshirt, menswear jacket, tailored outerwear, minimalist clothing',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'prod_leather_sneaker',
        title: 'Nordic Low-Top Leather Sneaker',
        slug: 'nordic-low-top-leather-sneaker',
        description:
          'Hand-stitched full-grain calfskin sneaker with tonal suede heel counter, cork footbed, and natural vulcanized rubber cup sole.',
        category: 'Footwear',
        price: 220,
        discountPrice: null,
        stock: 19,
        sku: 'NRD-FW-204',
        featured: true,
        rating: 4.8,
        reviewCount: 31,
        variations: [
          { name: 'Size', options: ['US 8', 'US 9', 'US 10', 'US 11'] },
          { name: 'Finish', options: ['Off-White', 'Warm Sand'] },
        ],
        imageUrl: STUDIO_IMAGE_MAP.sneaker,
        seoTitle: 'Nordic Low-Top Leather Sneaker | Minimalist Footwear',
        seoDescription: 'Full-grain calfskin low-top sneakers with natural rubber soles and cork insole support.',
        seoKeywords: 'minimalist sneaker, leather shoes, handmade footwear',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'prod_chrono_watch',
        title: 'Meridian Field Chronograph 40mm',
        slug: 'meridian-field-chronograph-40mm',
        description:
          'Brushed 316L stainless steel case with domed sapphire crystal, 5ATM water resistance, and vegetable-tanned saddle leather strap.',
        category: 'Accessories',
        price: 340,
        discountPrice: 295,
        stock: 14,
        sku: 'MRD-AC-309',
        featured: true,
        rating: 4.9,
        reviewCount: 19,
        variations: [
          { name: 'Strap', options: ['Saddle Tan', 'Espresso', 'Brushed Steel'] },
          { name: 'Dial', options: ['Slate Grey', 'Obsidian'] },
        ],
        imageUrl: STUDIO_IMAGE_MAP.watch,
        seoTitle: 'Meridian Field Chronograph 40mm | Everyday Timepiece',
        seoDescription: 'Sapphire crystal 40mm steel chronograph watch with vegetable-tanned leather strap.',
        seoKeywords: 'chronograph watch, minimalist watch, steel timepiece',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'prod_botanical_serum',
        title: 'Botanical Barrier Renewal Serum',
        slug: 'botanical-barrier-renewal-serum',
        description:
          'Cold-pressed squalane, niacinamide, and sea buckthorn elixir bottled in UV-protective amber glass for calm daily hydration.',
        category: 'Care & Grooming',
        price: 68,
        discountPrice: 56,
        stock: 54,
        sku: 'BTN-CG-412',
        featured: false,
        rating: 4.7,
        reviewCount: 63,
        variations: [
          { name: 'Volume', options: ['30ml', '50ml'] },
        ],
        imageUrl: STUDIO_IMAGE_MAP.skincare,
        seoTitle: 'Botanical Barrier Renewal Serum | Clean Skincare',
        seoDescription: 'Hydrating squalane and niacinamide daily serum in UV-protective amber glass.',
        seoKeywords: 'botanical serum, barrier skincare, clean beauty',
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  return [
    {
      id: 'prod_flagship_tier',
      title:
        siteType === 'saas'
          ? 'Team Growth Plan (Annual)'
          : siteType === 'educational'
            ? 'Full-Stack Engineering Cohort'
            : siteType === 'restaurant'
              ? 'Chef Seasonal Tasting Box'
              : siteType === 'agency' || siteType === 'business'
                ? 'Brand & Product Launch Sprint'
                : 'Signature Studio Edition',
      slug: 'signature-flagship-offering',
      description:
        'Comprehensive flagship package crafted with priority onboarding, dedicated deliverables, and transparent milestones.',
      category: 'Featured Offerings',
      price: siteType === 'restaurant' ? 95 : 299,
      discountPrice: siteType === 'restaurant' ? 82 : 249,
      stock: 40,
      sku: 'FG-SIG-001',
      featured: true,
      rating: 4.9,
      reviewCount: 27,
      variations: [
        { name: 'Tier', options: ['Standard', 'Priority'] },
      ],
      imageUrl: STUDIO_IMAGE_MAP.workspace,
      seoTitle: 'Signature Flagship Offering',
      seoDescription: 'Explore our flagship tier with instant online checkout and order tracking.',
      seoKeywords: `${siteType}, flagship offering, online booking`,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_essential_kit',
      title:
        siteType === 'saas'
          ? 'API Observability Add-On'
          : siteType === 'educational'
            ? 'Applied UI Systems Workshop'
            : siteType === 'restaurant'
              ? 'Single-Origin Espresso Roast'
              : 'Essential Companion Pack',
      slug: 'essential-companion-pack',
      description:
        'Focused modular package designed to pair seamlessly with your core workflow or gifting order.',
      category: 'Modules & Goods',
      price: siteType === 'restaurant' ? 28 : 119,
      discountPrice: null,
      stock: 65,
      sku: 'FG-MOD-002',
      featured: true,
      rating: 4.8,
      reviewCount: 18,
      variations: [
        { name: 'Edition', options: ['Digital', 'Physical Kit'] },
      ],
      imageUrl: STUDIO_IMAGE_MAP.ecommerce,
      seoTitle: 'Essential Companion Pack',
      seoDescription: 'Modular companion kit ready for immediate checkout.',
      seoKeywords: `${siteType}, companion pack`,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_collector_item',
      title:
        siteType === 'blog'
          ? 'Annual Print Monograph Vol. IV'
          : siteType === 'portfolio'
            ? 'Archival Giclee Studio Print'
            : 'Crafted Studio Accessory',
      slug: 'crafted-studio-accessory',
      description:
        'Limited-run physical artifact produced with archival materials and numbered certificate of authenticity.',
      category: 'Studio Editions',
      price: 145,
      discountPrice: 125,
      stock: 16,
      sku: 'FG-ART-003',
      featured: false,
      rating: 4.9,
      reviewCount: 12,
      variations: [
        { name: 'Format', options: ['Standard', 'Framed / Boxed'] },
      ],
      imageUrl: STUDIO_IMAGE_MAP.watch,
      seoTitle: 'Crafted Studio Accessory',
      seoDescription: 'Limited edition studio piece with numbered certificate.',
      seoKeywords: 'studio edition, print, crafted object',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function makeSampleReviews(products: StoreProduct[]): StoreReview[] {
  const first = products[0]?.id || 'prod_1';
  const second = products[1]?.id || first;
  return [
    {
      id: 'rev_1',
      productId: first,
      authorName: 'Claire Lindqvist',
      rating: 5,
      comment: 'Exceptional material weight and clean finishing. Arrived ahead of schedule with thoughtful packaging.',
      verifiedPurchase: true,
      createdAt: '2026-10-18T14:20:00Z',
    },
    {
      id: 'rev_2',
      productId: first,
      authorName: 'Marcus Chen',
      rating: 5,
      comment: 'Exact fit as listed in the sizing guide and holds structure all day.',
      verifiedPurchase: true,
      createdAt: '2026-10-29T09:45:00Z',
    },
    {
      id: 'rev_3',
      productId: second,
      authorName: 'Priya Nair',
      rating: 5,
      comment: 'Zero break-in time needed and pairs effortlessly with tailored trousers or denim.',
      verifiedPurchase: true,
      createdAt: '2026-11-05T16:10:00Z',
    },
  ];
}

function makeSampleCoupons(): StoreCoupon[] {
  return [
    {
      id: 'coup_welcome15',
      code: 'WELCOME15',
      discountType: 'percent',
      value: 15,
      minOrderAmount: 50,
      active: true,
      expiresAt: '2027-12-31',
    },
    {
      id: 'coup_save25',
      code: 'SAVE25',
      discountType: 'fixed',
      value: 25,
      minOrderAmount: 150,
      active: true,
      expiresAt: '2027-12-31',
    },
  ];
}

export function createDefaultStorefront(
  siteType: WebsiteType = 'ecommerce',
  options?: { brandName?: string; tagline?: string }
): StructuredStorefront {
  const meta = WEBSITE_TYPE_META.find((m) => m.id === siteType) || WEBSITE_TYPE_META[0];
  const products = makeSampleProducts(siteType);
  const reviews = makeSampleReviews(products);
  const coupons = makeSampleCoupons();

  const brandName =
    options?.brandName ||
    (siteType === 'ecommerce'
      ? 'Atelier Nord'
      : siteType === 'saas'
        ? 'PulseGrid Cloud'
        : siteType === 'restaurant'
          ? 'Hearth & Grain'
          : siteType === 'educational'
            ? 'Meridian Academy'
            : siteType === 'blog'
              ? 'Monoform Journal'
              : siteType === 'agency'
                ? 'Studio Kestrel'
                : siteType === 'portfolio'
                  ? 'Henrik Lind Studio'
                  : siteType === 'marketplace'
                    ? 'Foundry Collective'
                    : 'Northstar Advisory');

  const tagline =
    options?.tagline ||
    (siteType === 'ecommerce'
      ? 'Architectural essentials crafted in small seasonal runs.'
      : meta.tagline);

  const theme: StoreTheme = {
    primaryColor: meta.primaryColor,
    accentColor: meta.accentColor,
    backgroundColor: '#FAF9F6',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
    displayFont: 'Plus Jakarta Sans',
    bodyFont: 'Inter',
    galleryLayout: 'grid-3',
  };

  const sections: WebsiteSection[] = [
    {
      id: 'sec_hero',
      type: 'hero',
      title:
        siteType === 'ecommerce'
          ? 'Tailored Silhouettes for Everyday Movement'
          : `${brandName} — Built for Clarity & Craft`,
      subtitle: 'NEW COLLECTION · AUTUMN / WINTER EDITION',
      body: tagline,
      ctaLabel: siteType === 'ecommerce' || siteType === 'marketplace' ? 'Shop Collection' : 'Explore Catalog',
      ctaTarget: 'catalog',
      visible: true,
      imageUrl: STUDIO_IMAGE_MAP[meta.heroImageKey],
    },
    {
      id: 'sec_featured',
      type: 'featured',
      title: 'Featured Arrivals',
      subtitle: 'Curated bestsellers with real-time stock and instant checkout',
      body: 'Every item includes verified customer reviews, clear variation options, and transparent pricing.',
      ctaLabel: 'View All Items',
      ctaTarget: 'catalog',
      visible: true,
      columns: 3,
    },
    {
      id: 'sec_features',
      type: 'features',
      title: 'Why Customers Choose Us',
      subtitle: 'End-to-end reliability from browse to doorstep',
      body: '',
      ctaLabel: '',
      ctaTarget: 'catalog',
      visible: true,
      columns: 3,
      items: [
        {
          id: 'feat_1',
          title: 'Express Dispatch & Tracking',
          description: 'Complimentary tracked courier delivery on qualifying orders with live milestone updates.',
          meta: '48h Dispatch',
        },
        {
          id: 'feat_2',
          title: 'Verified Payment Gateways',
          description: 'Configurable Stripe and Razorpay checkout plus Cash on Delivery support.',
          meta: 'PCI-Ready',
        },
        {
          id: 'feat_3',
          title: '30-Day Hassle-Free Returns',
          description: 'Simple size exchanges and full refunds on unworn goods within 30 days.',
          meta: 'Guaranteed',
        },
      ],
    },
    {
      id: 'sec_story',
      type: 'story',
      title: `Inside ${brandName}`,
      subtitle: 'DESIGN PHILOSOPHY',
      body: 'We pair natural materials and disciplined engineering to create products that age gracefully over years of daily use rather than fleeting seasonal cycles.',
      ctaLabel: 'Contact Our Team',
      ctaTarget: 'contact',
      visible: true,
      imageUrl: STUDIO_IMAGE_MAP.ecommerce,
    },
    {
      id: 'sec_testimonials',
      type: 'testimonials',
      title: 'Customer Voices',
      subtitle: 'Rated 4.9 / 5 across verified orders',
      body: '',
      ctaLabel: '',
      ctaTarget: 'catalog',
      visible: true,
      columns: 3,
      items: [
        {
          id: 'test_1',
          title: 'Claire Lindqvist',
          description: 'The wool overshirt drapes cleanly and feels substantial without overheating indoors.',
          meta: 'Verified Buyer · Stockholm',
        },
        {
          id: 'test_2',
          title: 'Daniel Okafor',
          description: 'Seamless checkout, live tracking updates, and packaging with zero plastic waste.',
          meta: 'Verified Buyer · London',
        },
        {
          id: 'test_3',
          title: 'Ananya Verma',
          description: 'Applied WELCOME15 at checkout and received my chronograph in two business days.',
          meta: 'Verified Buyer · Bengaluru',
        },
      ],
    },
  ];

  return {
    version: 1,
    siteType,
    brandName,
    tagline,
    theme,
    navigation: [
      { label: 'Home', page: 'home' },
      { label: 'Shop', page: 'catalog' },
      { label: 'Wishlist', page: 'wishlist' },
      { label: 'Orders', page: 'orders' },
      { label: 'Account', page: 'account' },
      { label: 'Contact', page: 'contact' },
      { label: 'Admin', page: 'admin' },
    ],
    sections,
    storeConfig: {
      currency: 'USD',
      currencySymbol: '$',
      taxRatePercent: 8.5,
      flatShippingRate: 12,
      freeShippingThreshold: 150,
      stripeEnabled: true,
      razorpayEnabled: true,
      codEnabled: true,
      contactEmail: `hello@${brandName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'store'}.com`,
      supportPhone: '+1 (415) 555-0194',
      address: '420 Mercer Courtyard, Suite 3B, New York, NY 10013',
    },
    products,
    coupons,
    reviews,
    customers: [
      {
        id: 'cust_demo_1',
        name: 'Claire Lindqvist',
        email: 'claire.lindqvist@example.com',
        phone: '+46 70 123 4567',
        address: 'Biblioteksgatan 14',
        city: 'Stockholm',
        postalCode: '111 46',
        country: 'Sweden',
        orderCount: 1,
        totalSpent: 160.58,
        createdAt: '2026-10-18T14:20:00Z',
      },
    ],
    orders: [
      {
        id: 'ord_sample_1001',
        orderNumber: 'ORD-1001',
        customerId: 'cust_demo_1',
        customerName: 'Claire Lindqvist',
        customerEmail: 'claire.lindqvist@example.com',
        shippingAddress: 'Biblioteksgatan 14, Stockholm 111 46, Sweden',
        items: [
          {
            productId: products[0].id,
            title: products[0].title,
            sku: products[0].sku,
            price: products[0].discountPrice ?? products[0].price,
            quantity: 1,
            selectedVariations: { Size: 'M', Color: 'Camel' },
            imageUrl: products[0].imageUrl,
          },
        ],
        subtotal: products[0].discountPrice ?? products[0].price,
        discountAmount: 0,
        shippingAmount: 0,
        taxAmount: Number((((products[0].discountPrice ?? products[0].price) * 8.5) / 100).toFixed(2)),
        total: Number(((products[0].discountPrice ?? products[0].price) * 1.085).toFixed(2)),
        paymentProvider: 'cod',
        paymentStatus: 'pending_cod',
        fulfillmentStatus: 'shipped',
        trackingNumber: 'TRK-8849201-EU',
        createdAt: '2026-10-18T14:20:00Z',
        updatedAt: '2026-10-19T10:15:00Z',
      },
    ],
  };
}

export function normalizeStorefront(raw: Partial<StructuredStorefront>): StructuredStorefront {
  const siteType: WebsiteType =
    raw.siteType && WEBSITE_TYPE_META.some((m) => m.id === raw.siteType)
      ? raw.siteType
      : 'ecommerce';

  const base = createDefaultStorefront(siteType, {
    brandName: raw.brandName,
    tagline: raw.tagline,
  });

  const products: StoreProduct[] =
    Array.isArray(raw.products) && raw.products.length > 0
      ? raw.products.map((p, idx) => ({
          id: p.id || `prod_${idx + 1}`,
          title: p.title || `Product ${idx + 1}`,
          slug:
            p.slug ||
            (p.title || `product-${idx + 1}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, ''),
          description: p.description || 'Crafted studio product.',
          category: p.category || 'Collection',
          price: Number.isFinite(Number(p.price)) ? Number(p.price) : 99,
          discountPrice:
            p.discountPrice !== null && p.discountPrice !== undefined && Number(p.discountPrice) > 0
              ? Number(p.discountPrice)
              : null,
          stock: Number.isFinite(Number(p.stock)) ? Math.max(0, Math.round(Number(p.stock))) : 20,
          sku: p.sku || `SKU-${100 + idx}`,
          featured: typeof p.featured === 'boolean' ? p.featured : idx < 3,
          rating: Number.isFinite(Number(p.rating)) ? Math.min(5, Math.max(1, Number(p.rating))) : 4.8,
          reviewCount: Number.isFinite(Number(p.reviewCount)) ? Math.max(0, Number(p.reviewCount)) : 12,
          variations: Array.isArray(p.variations) ? p.variations : [],
          imageUrl: resolveStorefrontImage(p.imageUrl || p.title, idx % 2 === 0 ? 'jacket' : 'sneaker'),
          imageSvg: p.imageSvg,
          seoTitle: p.seoTitle || p.title || `Product ${idx + 1}`,
          seoDescription: p.seoDescription || (p.description || '').slice(0, 155),
          seoKeywords: p.seoKeywords || `${p.category || 'store'}, ${p.title || 'product'}`,
          createdAt: p.createdAt || new Date().toISOString(),
          updatedAt: p.updatedAt || new Date().toISOString(),
        }))
      : base.products;

  const sections: WebsiteSection[] =
    Array.isArray(raw.sections) && raw.sections.length > 0
      ? raw.sections.map((s, idx) => ({
          ...s,
          id: s.id || `sec_${idx + 1}`,
          type: s.type || 'custom',
          title: s.title || 'Section',
          subtitle: s.subtitle || '',
          body: s.body || '',
          ctaLabel: s.ctaLabel || '',
          ctaTarget: s.ctaTarget || 'catalog',
          visible: typeof s.visible === 'boolean' ? s.visible : true,
          imageUrl: s.imageUrl ? resolveStorefrontImage(s.imageUrl, 'fashion_hero') : undefined,
        }))
      : base.sections;

  return {
    version: raw.version || 1,
    siteType,
    brandName: raw.brandName || base.brandName,
    tagline: raw.tagline || base.tagline,
    theme: {
      ...base.theme,
      ...(raw.theme || {}),
    },
    navigation:
      Array.isArray(raw.navigation) && raw.navigation.length > 0 ? raw.navigation : base.navigation,
    sections,
    storeConfig: {
      ...base.storeConfig,
      ...(raw.storeConfig || {}),
    },
    products,
    coupons: Array.isArray(raw.coupons) && raw.coupons.length > 0 ? raw.coupons : base.coupons,
    reviews: Array.isArray(raw.reviews) && raw.reviews.length > 0 ? raw.reviews : makeSampleReviews(products),
    customers: Array.isArray(raw.customers) ? raw.customers : base.customers,
    orders: Array.isArray(raw.orders) ? raw.orders : base.orders,
  };
}
