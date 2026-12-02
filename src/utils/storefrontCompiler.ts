import type { ProjectFile, StructuredStorefront } from '../types';
import { normalizeStorefront } from './storefrontTemplates';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function parseStorefrontFromFiles(files: ProjectFile[]): StructuredStorefront | null {
  const sfFile = files.find((f) => f.path === 'storefront.json' || f.path.endsWith('/storefront.json'));
  if (!sfFile) return null;
  try {
    const parsed = JSON.parse(sfFile.content) as Partial<StructuredStorefront>;
    return normalizeStorefront(parsed);
  } catch {
    return null;
  }
}

export function compileStorefrontToFiles(
  storefront: StructuredStorefront,
  existingFiles: ProjectFile[] = []
): ProjectFile[] {
  const cleanJson = JSON.stringify(storefront, null, 2);

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(storefront.brandName)} — ${escapeHtml(storefront.tagline)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header class="site-header">
      <div class="container header-inner">
        <a href="#home" class="brand" data-nav="home">${escapeHtml(storefront.brandName)}</a>
        <nav class="main-nav" id="main-nav"></nav>
        <div class="header-actions">
          <button type="button" class="icon-btn" id="btn-wishlist" data-nav="wishlist">Wishlist (<span id="wishlist-count">0</span>)</button>
          <button type="button" class="btn-primary" id="btn-cart-toggle">Bag (<span id="cart-count">0</span>)</button>
        </div>
      </div>
    </header>

    <main id="app-root" class="container main-shell"></main>

    <aside id="cart-drawer" class="cart-drawer hidden" aria-hidden="true">
      <div class="cart-header">
        <h3>Shopping Bag</h3>
        <button type="button" id="btn-cart-close" class="icon-btn">Close</button>
      </div>
      <div id="cart-items" class="cart-items"></div>
      <div class="cart-footer">
        <div class="coupon-row">
          <input type="text" id="coupon-input" placeholder="Promo code (e.g. WELCOME15)" />
          <button type="button" id="btn-apply-coupon" class="btn-secondary">Apply</button>
        </div>
        <div id="cart-totals" class="cart-totals"></div>
        <button type="button" id="btn-go-checkout" class="btn-primary full-width">Proceed to Checkout</button>
      </div>
    </aside>

    <footer class="site-footer">
      <div class="container footer-grid">
        <div>
          <strong>${escapeHtml(storefront.brandName)}</strong>
          <p class="muted">${escapeHtml(storefront.tagline)}</p>
        </div>
        <div class="muted">
          <div>${escapeHtml(storefront.storeConfig.contactEmail)}</div>
          <div>${escapeHtml(storefront.storeConfig.supportPhone)}</div>
          <div>${escapeHtml(storefront.storeConfig.address)}</div>
        </div>
      </div>
    </footer>

    <script id="storefront-data" type="application/json">${cleanJson.replace(/<\/script>/gi, '<\\/script>')}</script>
    <script src="app.js"></script>
  </body>
</html>
`;

  const css = `:root {
  --primary: ${storefront.theme.primaryColor};
  --accent: ${storefront.theme.accentColor};
  --bg: ${storefront.theme.backgroundColor};
  --surface: ${storefront.theme.surfaceColor};
  --text: ${storefront.theme.textColor};
  --font-display: '${storefront.theme.displayFont}', system-ui, sans-serif;
  --font-body: '${storefront.theme.bodyFont}', system-ui, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--font-body);
  background: var(--bg);
  color: var(--text);
  line-height: 1.55;
}
.container { max-width: 1200px; margin: 0 auto; padding: 0 20px; }
.site-header {
  position: sticky; top: 0; z-index: 30;
  background: var(--surface); border-bottom: 1px solid #e2e8f0;
}
.header-inner { display: flex; align-items: center; justify-content: space-between; gap: 20px; height: 64px; }
.brand { font-family: var(--font-display); font-weight: 800; font-size: 18px; color: var(--primary); text-decoration: none; }
.main-nav { display: flex; flex-wrap: wrap; gap: 16px; }
.nav-link { background: none; border: none; font: inherit; font-size: 14px; color: #475569; cursor: pointer; padding: 6px 2px; }
.nav-link.active { color: var(--primary); font-weight: 600; border-bottom: 2px solid var(--accent); }
.header-actions { display: flex; align-items: center; gap: 10px; }
.btn-primary { background: var(--primary); color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font-weight: 600; font-size: 13px; cursor: pointer; }
.btn-secondary { background: #fff; color: var(--text); border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 14px; font-weight: 500; font-size: 13px; cursor: pointer; }
.icon-btn { background: transparent; border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 12px; font-size: 13px; cursor: pointer; color: var(--text); }
.full-width { width: 100%; }
.main-shell { padding: 32px 20px 64px; min-height: 70vh; }
.hero-card { background: var(--surface); border: 1px solid #e2e8f0; border-radius: 16px; padding: 40px; display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 28px; align-items: center; margin-bottom: 40px; }
.hero-title { font-family: var(--font-display); font-size: clamp(28px, 4vw, 42px); line-height: 1.12; margin: 10px 0 14px; }
.eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
.grid-products { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 20px; }
.card { background: var(--surface); border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
.card-img { width: 100%; aspect-ratio: 4/3; object-fit: cover; background: #f1f5f9; }
.card-body { padding: 16px; flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
.price-row { display: flex; align-items: baseline; gap: 8px; font-variant-numeric: tabular-nums; }
.price-now { font-weight: 700; font-size: 16px; }
.price-was { text-decoration: line-through; color: #94a3b8; font-size: 13px; }
.muted { color: #64748b; font-size: 13px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 20px; align-items: center; justify-content: space-between; }
.input { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: var(--text); }
.cart-drawer { position: fixed; top: 0; right: 0; width: 380px; max-width: 100%; height: 100vh; background: var(--surface); border-left: 1px solid #cbd5e1; z-index: 60; display: flex; flex-direction: column; padding: 20px; box-shadow: -12px 0 32px rgba(15,23,42,0.12); }
.cart-drawer.hidden { display: none; }
.cart-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; }
.cart-items { flex: 1; overflow-y: auto; padding: 12px 0; display: flex; flex-direction: column; gap: 12px; }
.cart-footer { border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; flex-direction: column; gap: 10px; }
.coupon-row { display: flex; gap: 8px; }
.coupon-row input { flex: 1; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; }
.site-footer { border-top: 1px solid #e2e8f0; background: var(--surface); padding: 32px 0; margin-top: 40px; }
.footer-grid { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 24px; }
`;

  const js = `(() => {
  const dataEl = document.getElementById('storefront-data');
  const STORE = dataEl ? JSON.parse(dataEl.textContent || '{}') : {};
  const state = {
    page: 'home',
    selectedProductId: null,
    search: '',
    category: 'ALL',
    cart: [],
    wishlist: [],
    couponCode: '',
    customer: null,
    orders: Array.isArray(STORE.orders) ? STORE.orders.slice() : []
  };

  function fmt(n) {
    return (STORE.storeConfig?.currencySymbol || '$') + Number(n || 0).toFixed(2);
  }

  function unitPrice(p) {
    return p.discountPrice && p.discountPrice > 0 ? p.discountPrice : p.price;
  }

  function calcTotals() {
    const subtotal = state.cart.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const coupon = (STORE.coupons || []).find(
      (c) => c.active && c.code.toUpperCase() === state.couponCode.toUpperCase() && subtotal >= c.minOrderAmount
    );
    const discount = coupon
      ? coupon.discountType === 'percent'
        ? (subtotal * coupon.value) / 100
        : Math.min(subtotal, coupon.value)
      : 0;
    const afterDiscount = Math.max(0, subtotal - discount);
    const cfg = STORE.storeConfig || {};
    const shipping =
      afterDiscount === 0 || (cfg.freeShippingThreshold > 0 && afterDiscount >= cfg.freeShippingThreshold)
        ? 0
        : Number(cfg.flatShippingRate || 0);
    const tax = (afterDiscount * Number(cfg.taxRatePercent || 0)) / 100;
    return { subtotal, discount, shipping, tax, total: afterDiscount + shipping + tax, coupon };
  }

  function renderNav() {
    const navEl = document.getElementById('main-nav');
    if (!navEl) return;
    navEl.innerHTML = (STORE.navigation || [])
      .map(
        (n) =>
          '<button type="button" class="nav-link ' +
          (state.page === n.page ? 'active' : '') +
          '" data-nav="' +
          n.page +
          '">' +
          n.label +
          '</button>'
      )
      .join('');
    document.getElementById('cart-count').textContent = String(
      state.cart.reduce((s, i) => s + i.qty, 0)
    );
    document.getElementById('wishlist-count').textContent = String(state.wishlist.length);
  }

  function renderProductCard(p) {
    return (
      '<article class="card">' +
      '<img class="card-img" src="' +
      (p.imageUrl || '') +
      '" alt="' +
      p.title +
      '" />' +
      '<div class="card-body">' +
      '<div>' +
      '<div class="muted">' +
      p.category +
      ' · ★ ' +
      p.rating +
      '</div>' +
      '<h3 style="margin:4px 0;font-size:15px;">' +
      p.title +
      '</h3>' +
      '<div class="price-row"><span class="price-now">' +
      fmt(unitPrice(p)) +
      '</span>' +
      (p.discountPrice ? '<span class="price-was">' + fmt(p.price) + '</span>' : '') +
      '</div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;">' +
      '<button type="button" class="btn-secondary" data-view-product="' +
      p.id +
      '">Details</button>' +
      '<button type="button" class="btn-primary" style="flex:1;" data-add-cart="' +
      p.id +
      '">Add to Bag</button>' +
      '</div>' +
      '</div>' +
      '</article>'
    );
  }

  function renderPage() {
    renderNav();
    const root = document.getElementById('app-root');
    if (!root) return;
    const products = STORE.products || [];

    if (state.page === 'home') {
      const hero = (STORE.sections || []).find((s) => s.type === 'hero' && s.visible);
      root.innerHTML =
        (hero
          ? '<section class="hero-card"><div><div class="eyebrow">' +
            (hero.subtitle || '') +
            '</div><h1 class="hero-title">' +
            hero.title +
            '</h1><p class="muted">' +
            hero.body +
            '</p><button type="button" class="btn-primary" data-nav="catalog">' +
            (hero.ctaLabel || 'Browse Catalog') +
            '</button></div>' +
            (hero.imageUrl
              ? '<img src="' + hero.imageUrl + '" alt="' + hero.title + '" style="width:100%;border-radius:12px;" />'
              : '') +
            '</section>'
          : '') +
        '<section><div class="toolbar"><h2>Featured Collection</h2><button type="button" class="btn-secondary" data-nav="catalog">View All</button></div>' +
        '<div class="grid-products">' +
        products.slice(0, 4).map(renderProductCard).join('') +
        '</div></section>';
      return;
    }

    if (state.page === 'catalog') {
      const cats = ['ALL'].concat([...new Set(products.map((p) => p.category))]);
      const filtered = products.filter((p) => {
        const matchCat = state.category === 'ALL' || p.category === state.category;
        const q = state.search.toLowerCase();
        const matchQ = !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
        return matchCat && matchQ;
      });
      root.innerHTML =
        '<div class="toolbar"><input id="catalog-search" class="input" placeholder="Search products..." value="' +
        state.search +
        '" /><div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        cats
          .map(
            (c) =>
              '<button type="button" class="btn-secondary" data-cat="' +
              c +
              '">' +
              c +
              '</button>'
          )
          .join('') +
        '</div></div><div class="grid-products">' +
        filtered.map(renderProductCard).join('') +
        '</div>';
      return;
    }

    if (state.page === 'product' && state.selectedProductId) {
      const p = products.find((x) => x.id === state.selectedProductId) || products[0];
      if (!p) return;
      root.innerHTML =
        '<button type="button" class="btn-secondary" data-nav="catalog" style="margin-bottom:16px;">Back to Shop</button>' +
        '<div class="hero-card"><img src="' +
        p.imageUrl +
        '" alt="' +
        p.title +
        '" style="width:100%;border-radius:12px;" />' +
        '<div><div class="eyebrow">' +
        p.category +
        ' · SKU ' +
        p.sku +
        '</div><h1 class="hero-title" style="font-size:28px;">' +
        p.title +
        '</h1><div class="price-row"><span class="price-now">' +
        fmt(unitPrice(p)) +
        '</span></div><p class="muted">' +
        p.description +
        '</p><p class="muted">Stock available: ' +
        p.stock +
        '</p><div style="display:flex;gap:10px;margin-top:16px;"><button type="button" class="btn-primary" data-add-cart="' +
        p.id +
        '">Add to Bag</button><button type="button" class="btn-secondary" data-toggle-wish="' +
        p.id +
        '">Save to Wishlist</button></div></div></div>';
      return;
    }

    if (state.page === 'checkout') {
      const t = calcTotals();
      root.innerHTML =
        '<h2>Checkout</h2><p class="muted">Review order totals, shipping, tax, and payment options.</p>' +
        '<div class="card" style="padding:20px;max-width:640px;">' +
        '<div>Subtotal: ' + fmt(t.subtotal) + '</div>' +
        '<div>Discount: -' + fmt(t.discount) + '</div>' +
        '<div>Shipping: ' + fmt(t.shipping) + '</div>' +
        '<div>Tax: ' + fmt(t.tax) + '</div>' +
        '<div style="font-weight:700;margin-top:8px;">Total: ' + fmt(t.total) + '</div>' +
        '<p class="muted" style="margin-top:12px;">Online card payments (Stripe & Razorpay) require configured provider keys on the server. Cash on Delivery creates an unpaid pending order.</p>' +
        '</div>';
      return;
    }

    if (state.page === 'orders') {
      root.innerHTML =
        '<h2>Order Tracking & History</h2>' +
        (state.orders.length === 0
          ? '<p class="muted">No orders placed yet.</p>'
          : state.orders
              .map(
                (o) =>
                  '<div class="card" style="padding:16px;margin-bottom:12px;"><strong>' +
                  o.orderNumber +
                  '</strong> — ' +
                  o.fulfillmentStatus +
                  ' (' +
                  o.paymentStatus +
                  ') · Total ' +
                  fmt(o.total) +
                  '</div>'
              )
              .join(''));
      return;
    }

    if (state.page === 'contact') {
      root.innerHTML =
        '<h2>Contact ' +
        STORE.brandName +
        '</h2><p class="muted">Email: ' +
        (STORE.storeConfig?.contactEmail || '') +
        ' · Phone: ' +
        (STORE.storeConfig?.supportPhone || '') +
        '</p>';
      return;
    }

    root.innerHTML =
      '<h2>' +
      state.page.toUpperCase() +
      '</h2><p class="muted">Interactive full storefront controls are available inside ForgeWorks Website Studio.</p>';
  }

  function renderCart() {
    const itemsEl = document.getElementById('cart-items');
    const totalsEl = document.getElementById('cart-totals');
    if (!itemsEl || !totalsEl) return;
    itemsEl.innerHTML =
      state.cart.length === 0
        ? '<p class="muted">Your bag is empty.</p>'
        : state.cart
            .map(
              (item) =>
                '<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #f1f5f9;padding-bottom:8px;">' +
                '<div><div style="font-weight:600;font-size:13px;">' +
                item.title +
                '</div><div class="muted">' +
                item.qty +
                ' x ' +
                fmt(item.unitPrice) +
                '</div></div>' +
                '<button type="button" class="icon-btn" data-remove-cart="' +
                item.productId +
                '">Remove</button></div>'
            )
            .join('');
    const t = calcTotals();
    totalsEl.innerHTML =
      '<div class="muted">Subtotal: ' +
      fmt(t.subtotal) +
      ' | Tax: ' +
      fmt(t.tax) +
      '</div><div style="font-weight:700;">Estimated Total: ' +
      fmt(t.total) +
      '</div>';
    renderNav();
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLElement)) return;
    const nav = target.closest('[data-nav]')?.getAttribute('data-nav');
    if (nav) {
      state.page = nav;
      renderPage();
      return;
    }
    const viewId = target.closest('[data-view-product]')?.getAttribute('data-view-product');
    if (viewId) {
      state.selectedProductId = viewId;
      state.page = 'product';
      renderPage();
      return;
    }
    const addId = target.closest('[data-add-cart]')?.getAttribute('data-add-cart');
    if (addId) {
      const prod = (STORE.products || []).find((p) => p.id === addId);
      if (prod) {
        const existing = state.cart.find((c) => c.productId === addId);
        if (existing) existing.qty += 1;
        else state.cart.push({ productId: prod.id, title: prod.title, unitPrice: unitPrice(prod), qty: 1 });
        renderCart();
        document.getElementById('cart-drawer')?.classList.remove('hidden');
      }
      return;
    }
    const remId = target.closest('[data-remove-cart]')?.getAttribute('data-remove-cart');
    if (remId) {
      state.cart = state.cart.filter((c) => c.productId !== remId);
      renderCart();
      return;
    }
    const wishId = target.closest('[data-toggle-wish]')?.getAttribute('data-toggle-wish');
    if (wishId) {
      if (state.wishlist.includes(wishId)) state.wishlist = state.wishlist.filter((w) => w !== wishId);
      else state.wishlist.push(wishId);
      renderNav();
      return;
    }
    const cat = target.closest('[data-cat]')?.getAttribute('data-cat');
    if (cat) {
      state.category = cat;
      renderPage();
    }
  });

  document.addEventListener('input', (ev) => {
    const target = ev.target;
    if (target instanceof HTMLInputElement && target.id === 'catalog-search') {
      state.search = target.value;
      renderPage();
    }
  });

  document.getElementById('btn-cart-toggle')?.addEventListener('click', () => {
    renderCart();
    document.getElementById('cart-drawer')?.classList.toggle('hidden');
  });
  document.getElementById('btn-cart-close')?.addEventListener('click', () => {
    document.getElementById('cart-drawer')?.classList.add('hidden');
  });
  document.getElementById('btn-apply-coupon')?.addEventListener('click', () => {
    const input = document.getElementById('coupon-input');
    if (input instanceof HTMLInputElement) {
      state.couponCode = input.value.trim();
      renderCart();
    }
  });
  document.getElementById('btn-go-checkout')?.addEventListener('click', () => {
    document.getElementById('cart-drawer')?.classList.add('hidden');
    state.page = 'checkout';
    renderPage();
  });

  renderPage();
  renderCart();
})();
`;

  const readme = `# ${storefront.brandName}

Website Type: **${storefront.siteType}**

## Included Files
- \`storefront.json\` — Structured storefront schema (sections, theme, products, variations, coupons, reviews, store config)
- \`index.html\` — Multi-view storefront markup
- \`styles.css\` — Responsive theme tokens and grid system
- \`app.js\` — Client-side catalog, product detail, wishlist, cart, coupon, and order history logic

## Payment Configuration
Configure \`STRIPE_SECRET_KEY\` and/or \`RAZORPAY_KEY_ID\` + \`RAZORPAY_KEY_SECRET\` on the backend server before enabling live card payments.
`;

  const baseFiles: ProjectFile[] = [
    { path: 'storefront.json', language: 'json', content: cleanJson },
    { path: 'index.html', language: 'html', content: html },
    { path: 'styles.css', language: 'css', content: css },
    { path: 'app.js', language: 'javascript', content: js },
    { path: 'README.md', language: 'markdown', content: readme },
  ];

  const preserved = existingFiles.filter(
    (f) => !['storefront.json', 'index.html', 'styles.css', 'app.js', 'README.md'].includes(f.path)
  );
  return [...baseFiles, ...preserved];
}
