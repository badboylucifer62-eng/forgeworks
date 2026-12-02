import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Heart,
  LogIn,
  Mail,
  MapPin,
  Minus,
  Package,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
  Truck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  PaymentGatewayConfig,
  StoreCustomer,
  StoreOrder,
  StoreOrderItem,
  StoreProduct,
  StoreReview,
  StructuredStorefront,
} from '../../types';
import {
  createRazorpayOrder,
  createStripeCheckoutSession,
  verifyRazorpayPayment,
  verifyStripeSession,
} from '../../services/aiClient';
import { resolveStorefrontImage } from '../../utils/storefrontAssets';

type StorefrontPage =
  | 'home'
  | 'catalog'
  | 'product'
  | 'wishlist'
  | 'checkout'
  | 'account'
  | 'orders'
  | 'contact';

interface CartEntry {
  key: string;
  productId: string;
  title: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  selectedVariations: Record<string, string>;
  imageUrl: string;
}

interface StorefrontLiveViewProps {
  projectId: string;
  storefront: StructuredStorefront;
  viewport: 'desktop' | 'tablet' | 'mobile';
  paymentConfig: PaymentGatewayConfig;
  onPlaceOrder: (order: StoreOrder, customer: StoreCustomer) => Promise<void> | void;
  onRegisterCustomer: (customer: StoreCustomer) => Promise<void> | void;
  onAddReview: (review: StoreReview) => Promise<void> | void;
  onOpenAdminPanel: () => void;
}

function getEffectivePrice(product: StoreProduct): number {
  return product.discountPrice && product.discountPrice > 0
    ? product.discountPrice
    : product.price;
}

export const StorefrontLiveView: React.FC<StorefrontLiveViewProps> = ({
  projectId,
  storefront,
  viewport,
  paymentConfig,
  onPlaceOrder,
  onRegisterCustomer,
  onAddReview,
  onOpenAdminPanel,
}) => {
  const [page, setPage] = useState<StorefrontPage>('home');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    storefront.products[0]?.id || null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'rating'>('featured');

  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [selectedVariations, setSelectedVariations] = useState<Record<string, string>>({});
  const [detailQty, setDetailQty] = useState(1);

  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string>('');
  const [couponMessage, setCouponMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [signedCustomer, setSignedCustomer] = useState<StoreCustomer | null>(null);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginEmail, setLoginEmail] = useState('claire.lindqvist@example.com');
  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: 'United States',
  });
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);

  const [checkoutForm, setCheckoutForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: 'United States',
  });
  const [paymentMethod, setPaymentMethod] = useState<'stripe' | 'razorpay' | 'cod'>(
    storefront.storeConfig.codEnabled ? 'cod' : 'stripe'
  );
  const [checkoutStatus, setCheckoutStatus] = useState<{
    busy: boolean;
    error?: string;
    guidance?: string;
    placedOrder?: StoreOrder;
  }>({ busy: false });

  const [orderLookupQuery, setOrderLookupQuery] = useState('');
  const [reviewForm, setReviewForm] = useState({ authorName: '', rating: 5, comment: '' });
  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [contactSent, setContactSent] = useState(false);

  const sym = storefront.storeConfig.currencySymbol || '$';
  const formatPrice = (val: number) => `${sym}${Number(val || 0).toFixed(2)}`;

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(storefront.products.map((p) => p.category)))],
    [storefront.products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = storefront.products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (featuredOnly && !p.featured) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q) &&
        !p.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
    }
    if (sortBy === 'rating') {
      return [...list].sort((a, b) => b.rating - a.rating);
    }
    return [...list].sort((a, b) => Number(b.featured) - Number(a.featured));
  }, [storefront.products, categoryFilter, featuredOnly, searchQuery, sortBy]);

  const activeProduct =
    storefront.products.find((p) => p.id === selectedProductId) || storefront.products[0] || null;

  const productReviews = useMemo(
    () =>
      activeProduct
        ? storefront.reviews.filter((r) => r.productId === activeProduct.id)
        : [],
    [storefront.reviews, activeProduct]
  );

  const relatedProducts = useMemo(() => {
    if (!activeProduct) return [];
    const sameCat = storefront.products.filter(
      (p) => p.id !== activeProduct.id && p.category === activeProduct.category
    );
    const others = storefront.products.filter(
      (p) => p.id !== activeProduct.id && p.category !== activeProduct.category
    );
    return [...sameCat, ...others].slice(0, 3);
  }, [storefront.products, activeProduct]);

  const totals = useMemo(() => {
    const subtotal = Number(
      cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2)
    );
    const matchedCoupon = storefront.coupons.find(
      (c) =>
        c.active &&
        c.code.toUpperCase() === appliedCouponCode.toUpperCase() &&
        subtotal >= c.minOrderAmount
    );
    const discount = matchedCoupon
      ? matchedCoupon.discountType === 'percent'
        ? Number(((subtotal * matchedCoupon.value) / 100).toFixed(2))
        : Number(Math.min(subtotal, matchedCoupon.value).toFixed(2))
      : 0;
    const afterDiscount = Math.max(0, subtotal - discount);
    const cfg = storefront.storeConfig;
    const shipping =
      afterDiscount === 0 ||
      (cfg.freeShippingThreshold > 0 && afterDiscount >= cfg.freeShippingThreshold)
        ? 0
        : Number(cfg.flatShippingRate || 0);
    const tax = Number(((afterDiscount * Number(cfg.taxRatePercent || 0)) / 100).toFixed(2));
    const total = Number((afterDiscount + shipping + tax).toFixed(2));
    return { subtotal, discount, shipping, tax, total, matchedCoupon };
  }, [cart, appliedCouponCode, storefront.coupons, storefront.storeConfig]);

  const openProductDetail = (product: StoreProduct) => {
    const initialVars: Record<string, string> = {};
    for (const v of product.variations) {
      if (v.options.length > 0) initialVars[v.name] = v.options[0];
    }
    setSelectedVariations(initialVars);
    setDetailQty(1);
    setSelectedProductId(product.id);
    setPage('product');
  };

  const addToCart = (
    product: StoreProduct,
    qty = 1,
    variations: Record<string, string> = {},
    openDrawer = true
  ) => {
    if (product.stock <= 0) return;
    const resolvedVars: Record<string, string> = { ...variations };
    for (const v of product.variations) {
      if (!resolvedVars[v.name] && v.options.length > 0) {
        resolvedVars[v.name] = v.options[0];
      }
    }
    const varKey = `${product.id}::${JSON.stringify(resolvedVars)}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === varKey);
      if (existing) {
        return prev.map((c) =>
          c.key === varKey ? { ...c, quantity: Math.min(product.stock, c.quantity + qty) } : c
        );
      }
      return [
        ...prev,
        {
          key: varKey,
          productId: product.id,
          title: product.title,
          sku: product.sku,
          unitPrice: getEffectivePrice(product),
          quantity: Math.min(product.stock, qty),
          selectedVariations: resolvedVars,
          imageUrl: resolveStorefrontImage(product.imageUrl),
        },
      ];
    });
    if (openDrawer) setCartOpen(true);
  };

  const buyNow = (product: StoreProduct, qty = 1, variations: Record<string, string> = {}) => {
    addToCart(product, qty, variations, false);
    setCartOpen(false);
    if (signedCustomer) {
      setCheckoutForm({
        name: signedCustomer.name,
        email: signedCustomer.email,
        phone: signedCustomer.phone,
        address: signedCustomer.address,
        city: signedCustomer.city,
        postalCode: signedCustomer.postalCode,
        country: signedCustomer.country,
      });
    }
    setCheckoutStatus({ busy: false });
    setPage('checkout');
  };

  const toggleWishlist = (productId: string) => {
    setWishlist((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleApplyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setAppliedCouponCode('');
      setCouponMessage(null);
      return;
    }
    const found = storefront.coupons.find((c) => c.active && c.code.toUpperCase() === code);
    if (!found) {
      setCouponMessage({ type: 'err', text: `Coupon "${code}" is invalid or inactive.` });
      return;
    }
    if (totals.subtotal < found.minOrderAmount) {
      setCouponMessage({
        type: 'err',
        text: `Minimum order of ${formatPrice(found.minOrderAmount)} required for ${found.code}.`,
      });
      return;
    }
    setAppliedCouponCode(found.code);
    setCouponMessage({
      type: 'ok',
      text:
        found.discountType === 'percent'
          ? `${found.code} applied (${found.value}% off)`
          : `${found.code} applied (${formatPrice(found.value)} off)`,
    });
  };

  const finalizeOrderRecord = async (
    provider: 'stripe' | 'razorpay' | 'cod',
    paymentStatus: 'paid' | 'pending_cod',
    paymentReference?: string,
    snapshot?: {
      checkoutForm: typeof checkoutForm;
      cart: CartEntry[];
      totals: {
        subtotal: number;
        discount: number;
        shipping: number;
        tax: number;
        total: number;
        matchedCouponCode?: string;
      };
    }
  ) => {
    const activeForm = snapshot ? snapshot.checkoutForm : checkoutForm;
    const activeCart = snapshot ? snapshot.cart : cart;
    const activeTotals = snapshot
      ? snapshot.totals
      : {
          subtotal: totals.subtotal,
          discount: totals.discount,
          shipping: totals.shipping,
          tax: totals.tax,
          total: totals.total,
          matchedCouponCode: totals.matchedCoupon?.code,
        };

    const now = new Date().toISOString();
    const orderNum = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
    const customerEmail = activeForm.email.trim();
    const existingCust = storefront.customers.find(
      (c) => c.email.toLowerCase() === customerEmail.toLowerCase()
    );
    const customer: StoreCustomer = existingCust
      ? {
          ...existingCust,
          name: activeForm.name.trim() || existingCust.name,
          phone: activeForm.phone.trim() || existingCust.phone,
          address: activeForm.address.trim() || existingCust.address,
          city: activeForm.city.trim() || existingCust.city,
          postalCode: activeForm.postalCode.trim() || existingCust.postalCode,
          country: activeForm.country.trim() || existingCust.country,
          orderCount: existingCust.orderCount + 1,
          totalSpent: Number((existingCust.totalSpent + activeTotals.total).toFixed(2)),
        }
      : {
          id: `cust_${Date.now().toString(36)}`,
          name: activeForm.name.trim(),
          email: customerEmail,
          phone: activeForm.phone.trim(),
          address: activeForm.address.trim(),
          city: activeForm.city.trim(),
          postalCode: activeForm.postalCode.trim(),
          country: activeForm.country.trim(),
          orderCount: 1,
          totalSpent: activeTotals.total,
          createdAt: now,
        };

    const orderItems: StoreOrderItem[] = activeCart.map((c) => ({
      productId: c.productId,
      title: c.title,
      sku: c.sku,
      price: c.unitPrice,
      quantity: c.quantity,
      selectedVariations: c.selectedVariations,
      imageUrl: c.imageUrl,
    }));

    const order: StoreOrder = {
      id: `ord_${Date.now().toString(36)}`,
      orderNumber: orderNum,
      customerId: customer.id,
      customerName: customer.name,
      customerEmail: customer.email,
      shippingAddress: `${activeForm.address}, ${activeForm.city} ${activeForm.postalCode}, ${activeForm.country}`,
      items: orderItems,
      subtotal: activeTotals.subtotal,
      discountAmount: activeTotals.discount,
      couponCode: activeTotals.matchedCouponCode,
      shippingAmount: activeTotals.shipping,
      taxAmount: activeTotals.tax,
      total: activeTotals.total,
      paymentProvider: provider,
      paymentStatus,
      paymentReference,
      fulfillmentStatus: 'pending',
      trackingNumber: `TRK-${Math.floor(1000000 + Math.random() * 8999999)}`,
      createdAt: now,
      updatedAt: now,
    };

    await onPlaceOrder(order, customer);
    setCart([]);
    setAppliedCouponCode('');
    setCheckoutStatus({ busy: false, placedOrder: order });
  };

  const finalizeOrderRef = useRef(finalizeOrderRecord);
  finalizeOrderRef.current = finalizeOrderRecord;
  const handledStripeReturnRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const stripeSessionId = url.searchParams.get('stripe_session_id');
    const stripeCancelled = url.searchParams.get('stripe_cancelled');
    const storageKey = `forgeworks_pending_stripe_${projectId}`;

    if (stripeCancelled === '1') {
      url.searchParams.delete('stripe_cancelled');
      window.history.replaceState({}, '', url.toString());
      setPage('checkout');
      setCheckoutStatus({
        busy: false,
        error: 'Stripe checkout was cancelled before payment completed.',
      });
      return;
    }

    if (!stripeSessionId || handledStripeReturnRef.current === stripeSessionId) {
      return;
    }
    handledStripeReturnRef.current = stripeSessionId;

    const cleanUrl = () => {
      url.searchParams.delete('stripe_session_id');
      window.history.replaceState({}, '', url.toString());
    };

    setPage('checkout');
    setCheckoutStatus({ busy: true });

    verifyStripeSession(stripeSessionId)
      .then(async (res) => {
        if (!res.paid) {
          cleanUrl();
          setCheckoutStatus({
            busy: false,
            error: `Stripe session status is "${res.paymentStatus}". Order was not recorded as paid.`,
          });
          return;
        }

        const rawSaved = window.sessionStorage.getItem(storageKey);
        if (!rawSaved) {
          cleanUrl();
          setCheckoutStatus({
            busy: false,
            error:
              'Stripe payment succeeded, but your pending checkout session snapshot was no longer in browser storage.',
            guidance: `Payment reference: ${res.paymentReference}`,
          });
          return;
        }

        try {
          const parsed = JSON.parse(rawSaved) as {
            sessionId: string;
            checkoutForm: typeof checkoutForm;
            cart: CartEntry[];
            totals: {
              subtotal: number;
              discount: number;
              shipping: number;
              tax: number;
              total: number;
              matchedCouponCode?: string;
            };
          };
          if (parsed.sessionId && parsed.sessionId !== stripeSessionId) {
            cleanUrl();
            setCheckoutStatus({
              busy: false,
              error: 'Returned Stripe session does not match the active checkout session.',
            });
            return;
          }
          await finalizeOrderRef.current('stripe', 'paid', res.paymentReference, {
            checkoutForm: parsed.checkoutForm,
            cart: parsed.cart,
            totals: parsed.totals,
          });
          window.sessionStorage.removeItem(storageKey);
          cleanUrl();
        } catch (parseErr) {
          cleanUrl();
          setCheckoutStatus({
            busy: false,
            error:
              parseErr instanceof Error
                ? parseErr.message
                : 'Failed to finalize verified Stripe order.',
          });
        }
      })
      .catch((err) => {
        cleanUrl();
        setCheckoutStatus({
          busy: false,
          error: err instanceof Error ? err.message : 'Unable to verify Stripe Checkout session.',
        });
      });
  }, [projectId]);

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (!checkoutForm.name.trim() || !checkoutForm.email.trim() || !checkoutForm.address.trim()) {
      setCheckoutStatus({ busy: false, error: 'Please complete name, email, and shipping address.' });
      return;
    }

    setCheckoutStatus({ busy: true });

    if (paymentMethod === 'cod') {
      await finalizeOrderRecord('cod', 'pending_cod');
      return;
    }

    const payload = {
      items: cart.map((c) => ({
        productId: c.productId,
        title: c.title,
        unitPrice: c.unitPrice,
        quantity: c.quantity,
      })),
      discountAmount: totals.discount,
      flatShippingRate: storefront.storeConfig.flatShippingRate,
      freeShippingThreshold: storefront.storeConfig.freeShippingThreshold,
      taxRatePercent: storefront.storeConfig.taxRatePercent,
      currency: storefront.storeConfig.currency,
      customerEmail: checkoutForm.email.trim(),
      returnUrl: typeof window !== 'undefined' ? window.location.href : undefined,
    };

    try {
      if (paymentMethod === 'stripe') {
        const session = await createStripeCheckoutSession(payload);
        if (session.checkoutUrl) {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(
              `forgeworks_pending_stripe_${projectId}`,
              JSON.stringify({
                sessionId: session.sessionId,
                checkoutForm,
                cart,
                totals: {
                  subtotal: totals.subtotal,
                  discount: totals.discount,
                  shipping: totals.shipping,
                  tax: totals.tax,
                  total: totals.total,
                  matchedCouponCode: totals.matchedCoupon?.code,
                },
              })
            );
          }
          window.location.assign(session.checkoutUrl);
          return;
        }
        setCheckoutStatus({
          busy: false,
          error: 'Stripe did not return a valid checkout URL.',
        });
        return;
      }

      if (paymentMethod === 'razorpay') {
        const rzOrder = await createRazorpayOrder(payload);
        // Load Razorpay Checkout script dynamically if configured
        const win = window as unknown as {
          Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
        };
        if (!win.Razorpay) {
          await new Promise<void>((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
            document.body.appendChild(script);
          });
        }
        if (!win.Razorpay) {
          throw new Error('Razorpay SDK unavailable in this browser.');
        }

        const rzp = new win.Razorpay({
          key: rzOrder.keyId,
          amount: rzOrder.amountSubunit,
          currency: rzOrder.currency,
          name: storefront.brandName,
          description: `Order (${cart.length} items)`,
          order_id: rzOrder.orderId,
          prefill: {
            name: checkoutForm.name,
            email: checkoutForm.email,
            contact: checkoutForm.phone,
          },
          handler: async (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            try {
              const verified = await verifyRazorpayPayment(response);
              if (verified.verified) {
                await finalizeOrderRecord('razorpay', 'paid', verified.paymentReference);
              } else {
                setCheckoutStatus({
                  busy: false,
                  error: 'Razorpay payment signature verification failed.',
                });
              }
            } catch (verErr) {
              setCheckoutStatus({
                busy: false,
                error: verErr instanceof Error ? verErr.message : 'Payment verification failed.',
              });
            }
          },
          modal: {
            ondismiss: () => {
              setCheckoutStatus({
                busy: false,
                error: 'Razorpay checkout was dismissed before payment completed.',
              });
            },
          },
        });
        rzp.open();
      }
    } catch (err: unknown) {
      const apiErr = err as { message?: string; guidance?: string };
      setCheckoutStatus({
        busy: false,
        error: apiErr?.message || 'Payment gateway request failed.',
        guidance: apiErr?.guidance,
      });
    }
  };

  const frameClass =
    viewport === 'desktop'
      ? 'w-full'
      : viewport === 'tablet'
        ? 'w-[768px] max-w-full mx-auto shadow-lg rounded-xl border border-slate-200 dark:border-slate-800'
        : 'w-[390px] max-w-full mx-auto shadow-lg rounded-2xl border-4 border-slate-800';

  const productGridCols =
    viewport === 'mobile'
      ? 'grid-cols-1'
      : storefront.theme.galleryLayout === 'grid-4'
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
        : storefront.theme.galleryLayout === 'editorial'
          ? 'grid-cols-1 md:grid-cols-2'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  const totalBagCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="h-full overflow-auto bg-slate-100 dark:bg-slate-950 p-3 sm:p-4 relative">
      <div
        className={`${frameClass} overflow-hidden transition-all`}
        style={{
          backgroundColor: storefront.theme.backgroundColor,
          color: storefront.theme.textColor,
          fontFamily: `${storefront.theme.bodyFont}, system-ui, sans-serif`,
        }}
      >
        {/* Storefront Top Navigation */}
        <header
          className="sticky top-0 z-20 border-b border-slate-200/80 px-4 sm:px-6"
          style={{ backgroundColor: storefront.theme.surfaceColor }}
        >
          <div className="max-w-6xl mx-auto h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setPage('home')}
              className="text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
              style={{
                color: storefront.theme.primaryColor,
                fontFamily: `${storefront.theme.displayFont}, system-ui, sans-serif`,
              }}
            >
              {storefront.brandName}
            </button>

            <nav className="hidden md:flex items-center gap-5 text-xs sm:text-sm">
              {storefront.navigation.map((item) => {
                if (item.page === 'admin') {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={onOpenAdminPanel}
                      className="text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
                    >
                      {item.label}
                    </button>
                  );
                }
                const isActive = page === item.page;
                return (
                  <button
                    key={`${item.page}-${item.label}`}
                    type="button"
                    onClick={() => setPage(item.page as StorefrontPage)}
                    className={`whitespace-nowrap shrink-0 transition-colors ${
                      isActive ? 'font-semibold underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
                    }`}
                    style={isActive ? { color: storefront.theme.primaryColor } : undefined}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPage('wishlist')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50 whitespace-nowrap"
                title="Wishlist"
              >
                <Heart
                  className={`w-3.5 h-3.5 ${wishlist.length > 0 ? 'fill-rose-500 text-rose-500' : ''}`}
                />
                <span className="tabular-nums">{wishlist.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setPage('account')}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50 whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                {signedCustomer ? signedCustomer.name.split(' ')[0] : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg text-white whitespace-nowrap"
                style={{ backgroundColor: storefront.theme.primaryColor }}
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Bag</span>
                <span className="tabular-nums">({totalBagCount})</span>
              </button>
            </div>
          </div>

          {viewport === 'mobile' && (
            <div className="flex items-center gap-3 overflow-x-auto pb-2 text-xs">
              {storefront.navigation.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() =>
                    item.page === 'admin'
                      ? onOpenAdminPanel()
                      : setPage(item.page as StorefrontPage)
                  }
                  className="whitespace-nowrap shrink-0 text-slate-600 hover:text-slate-900 font-medium"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </header>

        {/* Main Storefront Content */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-12 min-h-[540px]">
          {page === 'home' && (
            <div className="space-y-12">
              {storefront.sections
                .filter((sec) => sec.visible)
                .map((sec) => {
                  if (sec.type === 'hero') {
                    return (
                      <section
                        key={sec.id}
                        className="rounded-2xl border border-slate-200/80 overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-6 items-center p-6 sm:p-10"
                        style={{ backgroundColor: storefront.theme.surfaceColor }}
                      >
                        <div className="space-y-4">
                          {sec.subtitle && (
                            <div
                              className="text-[11px] font-bold tracking-wider uppercase"
                              style={{ color: storefront.theme.accentColor }}
                            >
                              {sec.subtitle}
                            </div>
                          )}
                          <h1
                            className="text-2xl sm:text-4xl font-bold tracking-tight leading-[1.12]"
                            style={{ fontFamily: `${storefront.theme.displayFont}, system-ui, sans-serif` }}
                          >
                            {sec.title}
                          </h1>
                          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                            {sec.body}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => setPage((sec.ctaTarget as StorefrontPage) || 'catalog')}
                              className="px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white"
                              style={{ backgroundColor: storefront.theme.primaryColor }}
                            >
                              {sec.ctaLabel || 'Explore Catalog'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPage('orders')}
                              className="px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium border border-slate-200 hover:bg-slate-50"
                            >
                              Track Order
                            </button>
                          </div>
                        </div>
                        <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100">
                          <img
                            src={resolveStorefrontImage(sec.imageUrl, 'fashion_hero')}
                            alt={sec.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      </section>
                    );
                  }

                  if (sec.type === 'featured' || sec.type === 'catalog') {
                    const displayProducts =
                      sec.type === 'featured'
                        ? storefront.products.filter((p) => p.featured).slice(0, 6)
                        : storefront.products;
                    const itemsToShow =
                      displayProducts.length > 0 ? displayProducts : storefront.products.slice(0, 4);
                    return (
                      <section key={sec.id} className="space-y-5">
                        <div className="flex flex-wrap items-end justify-between gap-4">
                          <div>
                            <h2
                              className="text-xl sm:text-2xl font-bold"
                              style={{ fontFamily: `${storefront.theme.displayFont}, system-ui, sans-serif` }}
                            >
                              {sec.title}
                            </h2>
                            {sec.subtitle && (
                              <p className="text-xs sm:text-sm text-slate-500 mt-1">{sec.subtitle}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setPage('catalog')}
                            className="text-xs sm:text-sm font-semibold hover:underline"
                            style={{ color: storefront.theme.accentColor }}
                          >
                            {sec.ctaLabel || 'Browse All'} →
                          </button>
                        </div>

                        <div className={`grid ${productGridCols} gap-5`}>
                          {itemsToShow.map((product) => {
                            const eff = getEffectivePrice(product);
                            const isWished = wishlist.includes(product.id);
                            return (
                              <article
                                key={product.id}
                                className="rounded-xl border border-slate-200/90 overflow-hidden flex flex-col justify-between"
                                style={{ backgroundColor: storefront.theme.surfaceColor }}
                              >
                                <div>
                                  <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                                    <button
                                      type="button"
                                      onClick={() => openProductDetail(product)}
                                      className="w-full h-full block"
                                    >
                                      <img
                                        src={resolveStorefrontImage(product.imageUrl)}
                                        alt={product.title}
                                        className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-200"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleWishlist(product.id)}
                                      aria-label="Toggle wishlist"
                                      className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-white/90 border border-slate-200"
                                    >
                                      <Heart
                                        className={`w-3.5 h-3.5 ${
                                          isWished ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                                        }`}
                                      />
                                    </button>
                                  </div>
                                  <div className="p-4 space-y-1.5">
                                    <div className="text-[11px] text-slate-500 flex items-center justify-between">
                                      <span>{product.category}</span>
                                      <span className="tabular-nums">★ {product.rating.toFixed(1)} ({product.reviewCount})</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => openProductDetail(product)}
                                      className="text-sm font-semibold text-left hover:underline block"
                                    >
                                      {product.title}
                                    </button>
                                    <div className="flex items-baseline gap-2 tabular-nums">
                                      <span className="text-base font-bold">{formatPrice(eff)}</span>
                                      {product.discountPrice && product.discountPrice > 0 && (
                                        <span className="text-xs line-through text-slate-400">
                                          {formatPrice(product.price)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="px-4 pb-4 flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={product.stock <= 0}
                                    onClick={() => addToCart(product, 1)}
                                    className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                                    style={{ backgroundColor: storefront.theme.primaryColor }}
                                  >
                                    {product.stock > 0 ? 'Add to Bag' : 'Out of Stock'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={product.stock <= 0}
                                    onClick={() => buyNow(product, 1)}
                                    className="py-2 px-3 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    Buy Now
                                  </button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  }

                  if (sec.type === 'story') {
                    return (
                      <section
                        key={sec.id}
                        className="rounded-2xl border border-slate-200/80 p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-6 items-center"
                        style={{ backgroundColor: storefront.theme.surfaceColor }}
                      >
                        <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100">
                          <img
                            src={resolveStorefrontImage(sec.imageUrl, 'ecommerce')}
                            alt={sec.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="space-y-3">
                          {sec.subtitle && (
                            <div
                              className="text-[11px] font-bold uppercase tracking-wider"
                              style={{ color: storefront.theme.accentColor }}
                            >
                              {sec.subtitle}
                            </div>
                          )}
                          <h2
                            className="text-xl sm:text-2xl font-bold"
                            style={{ fontFamily: `${storefront.theme.displayFont}, system-ui, sans-serif` }}
                          >
                            {sec.title}
                          </h2>
                          <p className="text-sm text-slate-600 leading-relaxed">{sec.body}</p>
                          {sec.ctaLabel && (
                            <button
                              type="button"
                              onClick={() => setPage((sec.ctaTarget as StorefrontPage) || 'contact')}
                              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
                            >
                              {sec.ctaLabel}
                            </button>
                          )}
                        </div>
                      </section>
                    );
                  }

                  return (
                    <section key={sec.id} className="space-y-4">
                      <div>
                        <h2
                          className="text-xl font-bold"
                          style={{ fontFamily: `${storefront.theme.displayFont}, system-ui, sans-serif` }}
                        >
                          {sec.title}
                        </h2>
                        {sec.subtitle && <p className="text-xs text-slate-500 mt-1">{sec.subtitle}</p>}
                        {sec.body && <p className="text-sm text-slate-600 mt-2">{sec.body}</p>}
                      </div>
                      {sec.items && sec.items.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {sec.items.map((item) => (
                            <div
                              key={item.id}
                              className="p-5 rounded-xl border border-slate-200/80 space-y-2"
                              style={{ backgroundColor: storefront.theme.surfaceColor }}
                            >
                              {item.meta && (
                                <div
                                  className="text-[11px] font-semibold uppercase tracking-wide"
                                  style={{ color: storefront.theme.accentColor }}
                                >
                                  {item.meta}
                                </div>
                              )}
                              <h3 className="text-sm font-semibold">{item.title}</h3>
                              <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
            </div>
          )}

          {page === 'catalog' && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold">Catalog</h1>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Showing {filteredProducts.length} of {storefront.products.length} items
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search products..."
                      className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white w-48"
                    />
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="rating">Top Rated</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setFeaturedOnly((v) => !v)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                      featuredOnly
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Featured Only
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-200/80">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      categoryFilter === cat
                        ? 'text-white'
                        : 'text-slate-600 hover:bg-slate-200/60'
                    }`}
                    style={
                      categoryFilter === cat
                        ? { backgroundColor: storefront.theme.primaryColor }
                        : undefined
                    }
                  >
                    {cat === 'ALL' ? 'All Categories' : cat}
                  </button>
                ))}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="p-10 text-center rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="text-sm font-semibold">No products match your filters</div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setFeaturedOnly(false);
                    }}
                    className="text-xs font-medium text-blue-600 hover:underline"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className={`grid ${productGridCols} gap-5`}>
                  {filteredProducts.map((product) => {
                    const eff = getEffectivePrice(product);
                    const isWished = wishlist.includes(product.id);
                    return (
                      <article
                        key={product.id}
                        className="rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between bg-white"
                      >
                        <div>
                          <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => openProductDetail(product)}
                              className="w-full h-full block"
                            >
                              <img
                                src={resolveStorefrontImage(product.imageUrl)}
                                alt={product.title}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleWishlist(product.id)}
                              className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-white/90 border border-slate-200"
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${
                                  isWished ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                                }`}
                              />
                            </button>
                          </div>
                          <div className="p-4 space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>{product.category}</span>
                              <span className="tabular-nums">
                                ★ {product.rating.toFixed(1)} ·{' '}
                                {product.stock > 5
                                  ? `${product.stock} in stock`
                                  : product.stock > 0
                                    ? `Only ${product.stock} left`
                                    : 'Sold out'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openProductDetail(product)}
                              className="text-sm font-semibold text-left hover:underline block"
                            >
                              {product.title}
                            </button>
                            <div className="flex items-baseline gap-2 tabular-nums">
                              <span className="text-base font-bold">{formatPrice(eff)}</span>
                              {product.discountPrice && product.discountPrice > 0 && (
                                <span className="text-xs line-through text-slate-400">
                                  {formatPrice(product.price)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="px-4 pb-4 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={product.stock <= 0}
                            onClick={() => addToCart(product, 1)}
                            className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                            style={{ backgroundColor: storefront.theme.primaryColor }}
                          >
                            Add to Bag
                          </button>
                          <button
                            type="button"
                            disabled={product.stock <= 0}
                            onClick={() => buyNow(product, 1)}
                            className="py-2 px-3 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Buy Now
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {page === 'product' && activeProduct && (
            <section className="space-y-10">
              <button
                type="button"
                onClick={() => setPage('catalog')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                ← Back to Catalog
              </button>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-white p-6 rounded-2xl border border-slate-200">
                <div className="aspect-[4/3] rounded-xl overflow-hidden bg-slate-100">
                  <img
                    src={resolveStorefrontImage(activeProduct.imageUrl)}
                    alt={activeProduct.title}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {activeProduct.category} · SKU {activeProduct.sku}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-amber-600 tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      {activeProduct.rating.toFixed(1)} ({productReviews.length || activeProduct.reviewCount} reviews)
                    </span>
                  </div>

                  <h1 className="text-2xl font-bold">{activeProduct.title}</h1>

                  <div className="flex items-baseline gap-3 tabular-nums">
                    <span className="text-2xl font-bold">
                      {formatPrice(getEffectivePrice(activeProduct))}
                    </span>
                    {activeProduct.discountPrice && activeProduct.discountPrice > 0 && (
                      <span className="text-sm line-through text-slate-400">
                        {formatPrice(activeProduct.price)}
                      </span>
                    )}
                    <span className="text-xs text-emerald-700 font-medium">
                      {activeProduct.stock > 0 ? `${activeProduct.stock} available` : 'Out of stock'}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed">{activeProduct.description}</p>

                  {/* Variations */}
                  {activeProduct.variations.map((v) => (
                    <div key={v.name} className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">{v.name}</div>
                      <div className="flex flex-wrap gap-2">
                        {v.options.map((opt) => {
                          const selected =
                            (selectedVariations[v.name] || v.options[0]) === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setSelectedVariations((prev) => ({ ...prev, [v.name]: opt }))
                              }
                              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                                selected
                                  ? 'text-white border-transparent'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                              }`}
                              style={
                                selected
                                  ? { backgroundColor: storefront.theme.primaryColor }
                                  : undefined
                              }
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <div className="inline-flex items-center border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                        className="p-2 hover:bg-slate-50"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-3 text-xs font-semibold tabular-nums">{detailQty}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDetailQty((q) => Math.min(Math.max(1, activeProduct.stock), q + 1))
                        }
                        className="p-2 hover:bg-slate-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={activeProduct.stock <= 0}
                      onClick={() => addToCart(activeProduct, detailQty, selectedVariations)}
                      className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                      style={{ backgroundColor: storefront.theme.primaryColor }}
                    >
                      Add to Bag
                    </button>

                    <button
                      type="button"
                      disabled={activeProduct.stock <= 0}
                      onClick={() => buyNow(activeProduct, detailQty, selectedVariations)}
                      className="py-2.5 px-4 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Buy Now
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleWishlist(activeProduct.id)}
                      className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50"
                      title="Save to Wishlist"
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          wishlist.includes(activeProduct.id)
                            ? 'fill-rose-500 text-rose-500'
                            : 'text-slate-600'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Reviews */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
                  <h3 className="text-base font-semibold">Customer Reviews</h3>
                  {productReviews.length === 0 ? (
                    <p className="text-xs text-slate-500">No reviews yet. Be the first to review this product.</p>
                  ) : (
                    <div className="space-y-3">
                      {productReviews.map((rev) => (
                        <div key={rev.id} className="pb-3 border-b border-slate-100 last:border-0">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">{rev.authorName}</span>
                            <span className="text-amber-600 tabular-nums">★ {rev.rating}/5</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{rev.comment}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reviewForm.authorName.trim() || !reviewForm.comment.trim()) return;
                    onAddReview({
                      id: `rev_${Date.now().toString(36)}`,
                      productId: activeProduct.id,
                      authorName: reviewForm.authorName.trim(),
                      rating: reviewForm.rating,
                      comment: reviewForm.comment.trim(),
                      verifiedPurchase: true,
                      createdAt: new Date().toISOString(),
                    });
                    setReviewForm({ authorName: '', rating: 5, comment: '' });
                  }}
                  className="bg-white p-6 rounded-xl border border-slate-200 space-y-3"
                >
                  <h3 className="text-base font-semibold">Write a Review</h3>
                  <input
                    type="text"
                    required
                    value={reviewForm.authorName}
                    onChange={(e) => setReviewForm((f) => ({ ...f, authorName: e.target.value }))}
                    placeholder="Your name"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200"
                  />
                  <select
                    value={reviewForm.rating}
                    onChange={(e) => setReviewForm((f) => ({ ...f, rating: Number(e.target.value) }))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200"
                  >
                    <option value={5}>5 Stars — Excellent</option>
                    <option value={4}>4 Stars — Very Good</option>
                    <option value={3}>3 Stars — Good</option>
                    <option value={2}>2 Stars — Fair</option>
                    <option value={1}>1 Star — Poor</option>
                  </select>
                  <textarea
                    rows={3}
                    required
                    value={reviewForm.comment}
                    onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))}
                    placeholder="Share your experience with quality, fit, and delivery..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-lg text-white"
                    style={{ backgroundColor: storefront.theme.primaryColor }}
                  >
                    Submit Review
                  </button>
                </form>
              </div>

              {/* Related Products */}
              {relatedProducts.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-lg font-bold">Related Products</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {relatedProducts.map((rp) => (
                      <div
                        key={rp.id}
                        className="bg-white rounded-xl border border-slate-200 overflow-hidden p-3 space-y-2"
                      >
                        <button
                          type="button"
                          onClick={() => openProductDetail(rp)}
                          className="aspect-[4/3] w-full rounded-lg overflow-hidden bg-slate-100 block"
                        >
                          <img
                            src={resolveStorefrontImage(rp.imageUrl)}
                            alt={rp.title}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openProductDetail(rp)}
                          className="text-xs font-semibold hover:underline block text-left"
                        >
                          {rp.title}
                        </button>
                        <div className="text-xs font-bold tabular-nums">
                          {formatPrice(getEffectivePrice(rp))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {page === 'wishlist' && (
            <section className="space-y-5">
              <h1 className="text-2xl font-bold">Saved Wishlist</h1>
              {wishlist.length === 0 ? (
                <div className="p-10 bg-white rounded-xl border border-slate-200 text-center space-y-2">
                  <Heart className="w-7 h-7 text-slate-300 mx-auto" />
                  <div className="text-sm font-medium">Your wishlist is empty</div>
                  <button
                    type="button"
                    onClick={() => setPage('catalog')}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Browse Catalog
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {storefront.products
                    .filter((p) => wishlist.includes(p.id))
                    .map((p) => (
                      <div
                        key={p.id}
                        className="bg-white rounded-xl border border-slate-200 overflow-hidden p-4 space-y-3"
                      >
                        <img
                          src={resolveStorefrontImage(p.imageUrl)}
                          alt={p.title}
                          className="w-full aspect-[4/3] object-cover rounded-lg"
                        />
                        <div className="text-sm font-semibold">{p.title}</div>
                        <div className="text-sm font-bold tabular-nums">
                          {formatPrice(getEffectivePrice(p))}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => addToCart(p, 1)}
                            className="flex-1 py-2 text-xs font-semibold rounded-lg text-white"
                            style={{ backgroundColor: storefront.theme.primaryColor }}
                          >
                            Move to Bag
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWishlist(p.id)}
                            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}

          {page === 'checkout' && (
            <section className="space-y-6">
              <h1 className="text-2xl font-bold">Checkout</h1>

              {checkoutStatus.placedOrder ? (
                <div className="bg-white p-8 rounded-2xl border border-emerald-200 space-y-4 max-w-xl">
                  <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-5 h-5" />
                    Order {checkoutStatus.placedOrder.orderNumber} Recorded
                  </div>
                  <p className="text-xs text-slate-600">
                    Tracking Number:{' '}
                    <span className="font-mono font-semibold">
                      {checkoutStatus.placedOrder.trackingNumber}
                    </span>{' '}
                    · Payment Status: {checkoutStatus.placedOrder.paymentStatus}
                  </p>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutStatus({ busy: false });
                        setPage('orders');
                      }}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-white"
                      style={{ backgroundColor: storefront.theme.primaryColor }}
                    >
                      View Order Tracking
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutStatus({ busy: false });
                        setPage('catalog');
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200"
                    >
                      Continue Shopping
                    </button>
                  </div>
                </div>
              ) : cart.length === 0 ? (
                <div className="p-10 bg-white rounded-xl border border-slate-200 text-center space-y-2">
                  <div className="text-sm font-semibold">Your bag is empty</div>
                  <button
                    type="button"
                    onClick={() => setPage('catalog')}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Return to Shop
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleCheckoutSubmit}
                  className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
                >
                  <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-slate-200 space-y-5">
                    <h2 className="text-base font-semibold">1. Shipping & Contact Details</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <input
                        type="text"
                        required
                        placeholder="Full Name"
                        value={checkoutForm.name}
                        onChange={(e) => setCheckoutForm((f) => ({ ...f, name: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="email"
                        required
                        placeholder="Email Address"
                        value={checkoutForm.email}
                        onChange={(e) => setCheckoutForm((f) => ({ ...f, email: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        placeholder="Phone Number"
                        value={checkoutForm.phone}
                        onChange={(e) => setCheckoutForm((f) => ({ ...f, phone: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Street Address"
                        value={checkoutForm.address}
                        onChange={(e) => setCheckoutForm((f) => ({ ...f, address: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        required
                        placeholder="City"
                        value={checkoutForm.city}
                        onChange={(e) => setCheckoutForm((f) => ({ ...f, city: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Postal Code"
                        value={checkoutForm.postalCode}
                        onChange={(e) =>
                          setCheckoutForm((f) => ({ ...f, postalCode: e.target.value }))
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>

                    <div className="pt-4 border-t border-slate-200 space-y-3">
                      <h2 className="text-base font-semibold">2. Payment Gateway</h2>
                      <div className="space-y-2 text-xs">
                        {storefront.storeConfig.stripeEnabled && (
                          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                            <input
                              type="radio"
                              name="paymentMethod"
                              checked={paymentMethod === 'stripe'}
                              onChange={() => setPaymentMethod('stripe')}
                            />
                            <div className="flex-1">
                              <div className="font-semibold flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5" />
                                Stripe Checkout (Cards, Apple Pay, Google Pay)
                              </div>
                              <div className="text-slate-500 mt-0.5">
                                {paymentConfig.stripeConfigured
                                  ? 'Live Stripe session endpoint active on server.'
                                  : 'Server secret STRIPE_SECRET_KEY not configured yet — checkout will report setup instructions instead of simulating payment.'}
                              </div>
                            </div>
                          </label>
                        )}

                        {storefront.storeConfig.razorpayEnabled && (
                          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                            <input
                              type="radio"
                              name="paymentMethod"
                              checked={paymentMethod === 'razorpay'}
                              onChange={() => setPaymentMethod('razorpay')}
                            />
                            <div className="flex-1">
                              <div className="font-semibold flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5" />
                                Razorpay (UPI, Netbanking, Cards)
                              </div>
                              <div className="text-slate-500 mt-0.5">
                                {paymentConfig.razorpayConfigured
                                  ? 'Live Razorpay order + HMAC verification active.'
                                  : 'Server secrets RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured yet.'}
                              </div>
                            </div>
                          </label>
                        )}

                        {storefront.storeConfig.codEnabled && (
                          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                            <input
                              type="radio"
                              name="paymentMethod"
                              checked={paymentMethod === 'cod'}
                              onChange={() => setPaymentMethod('cod')}
                            />
                            <div className="flex-1">
                              <div className="font-semibold">Cash on Delivery / Pay on Invoice</div>
                              <div className="text-slate-500 mt-0.5">
                                Records an unpaid pending order (paymentStatus: pending_cod) for fulfillment tracking.
                              </div>
                            </div>
                          </label>
                        )}
                      </div>
                    </div>

                    {checkoutStatus.error && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                        <div className="font-semibold flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          {checkoutStatus.error}
                        </div>
                        {checkoutStatus.guidance && <p>{checkoutStatus.guidance}</p>}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={checkoutStatus.busy}
                      className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                      style={{ backgroundColor: storefront.theme.primaryColor }}
                    >
                      {checkoutStatus.busy
                        ? 'Processing Gateway Request...'
                        : paymentMethod === 'cod'
                          ? `Place Order (${formatPrice(totals.total)} Due on Delivery)`
                          : `Continue to ${paymentMethod === 'stripe' ? 'Stripe' : 'Razorpay'} (${formatPrice(totals.total)})`}
                    </button>
                  </div>

                  {/* Summary Column */}
                  <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 text-xs">
                    <h3 className="text-sm font-semibold">Order Summary</h3>
                    <div className="space-y-2 border-b border-slate-100 pb-3">
                      {cart.map((item) => (
                        <div key={item.key} className="flex justify-between gap-2">
                          <span className="text-slate-700">
                            {item.quantity} × {item.title}
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatPrice(item.unitPrice * item.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5 tabular-nums">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span>{formatPrice(totals.subtotal)}</span>
                      </div>
                      {totals.discount > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Discount ({totals.matchedCoupon?.code})</span>
                          <span>-{formatPrice(totals.discount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-600">
                        <span>Shipping</span>
                        <span>{totals.shipping === 0 ? 'Free' : formatPrice(totals.shipping)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Tax ({storefront.storeConfig.taxRatePercent}%)</span>
                        <span>{formatPrice(totals.tax)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200">
                        <span>Total</span>
                        <span>{formatPrice(totals.total)}</span>
                      </div>
                    </div>
                  </div>
                </form>
              )}
            </section>
          )}

          {page === 'account' && (
            <section className="max-w-lg mx-auto bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
              {signedCustomer ? (
                <div className="space-y-4">
                  <h1 className="text-xl font-bold">Welcome, {signedCustomer.name}</h1>
                  <div className="text-xs text-slate-600 space-y-1">
                    <div>Email: {signedCustomer.email}</div>
                    <div>
                      Address: {signedCustomer.address}, {signedCustomer.city} {signedCustomer.postalCode}
                    </div>
                    <div className="tabular-nums">
                      Orders: {signedCustomer.orderCount} · Total Spent: {formatPrice(signedCustomer.totalSpent)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPage('orders')}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-white"
                      style={{ backgroundColor: storefront.theme.primaryColor }}
                    >
                      View My Orders
                    </button>
                    <button
                      type="button"
                      onClick={() => setSignedCustomer(null)}
                      className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex gap-2 border-b border-slate-200 pb-2">
                    <button
                      type="button"
                      onClick={() => setAuthTab('login')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                        authTab === 'login' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      Customer Login
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthTab('register')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                        authTab === 'register' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      Create Account
                    </button>
                  </div>

                  {authTab === 'login' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const match = storefront.customers.find(
                          (c) => c.email.toLowerCase() === loginEmail.trim().toLowerCase()
                        );
                        if (!match) {
                          setAuthFeedback('No account found for that email. Try Register or use claire.lindqvist@example.com');
                          return;
                        }
                        setSignedCustomer(match);
                        setAuthFeedback(null);
                      }}
                      className="space-y-3 text-xs"
                    >
                      <input
                        type="email"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="Customer email"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 text-xs font-semibold rounded-lg text-white"
                        style={{ backgroundColor: storefront.theme.primaryColor }}
                      >
                        Sign In to Account
                      </button>
                    </form>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const newCust: StoreCustomer = {
                          id: `cust_${Date.now().toString(36)}`,
                          name: regForm.name.trim(),
                          email: regForm.email.trim(),
                          phone: regForm.phone.trim(),
                          address: regForm.address.trim(),
                          city: regForm.city.trim(),
                          postalCode: regForm.postalCode.trim(),
                          country: regForm.country.trim(),
                          orderCount: 0,
                          totalSpent: 0,
                          createdAt: new Date().toISOString(),
                        };
                        await onRegisterCustomer(newCust);
                        setSignedCustomer(newCust);
                        setAuthFeedback(null);
                      }}
                      className="space-y-3 text-xs"
                    >
                      <input
                        type="text"
                        required
                        placeholder="Full Name"
                        value={regForm.name}
                        onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="email"
                        required
                        placeholder="Email Address"
                        value={regForm.email}
                        onChange={(e) => setRegForm((f) => ({ ...f, email: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        placeholder="Phone"
                        value={regForm.phone}
                        onChange={(e) => setRegForm((f) => ({ ...f, phone: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        placeholder="Street Address"
                        value={regForm.address}
                        onChange={(e) => setRegForm((f) => ({ ...f, address: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="City"
                          value={regForm.city}
                          onChange={(e) => setRegForm((f) => ({ ...f, city: e.target.value }))}
                          className="px-3 py-2 rounded-lg border border-slate-200"
                        />
                        <input
                          type="text"
                          placeholder="Postal Code"
                          value={regForm.postalCode}
                          onChange={(e) => setRegForm((f) => ({ ...f, postalCode: e.target.value }))}
                          className="px-3 py-2 rounded-lg border border-slate-200"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2.5 text-xs font-semibold rounded-lg text-white inline-flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: storefront.theme.primaryColor }}
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Register Customer Account
                      </button>
                    </form>
                  )}

                  {authFeedback && <p className="text-xs text-rose-600">{authFeedback}</p>}
                </div>
              )}
            </section>
          )}

          {page === 'orders' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold">Order History & Tracking</h1>
                  <p className="text-xs text-slate-500">
                    Track shipment milestones or filter by order number / customer email
                  </p>
                </div>
                <input
                  type="text"
                  value={orderLookupQuery}
                  onChange={(e) => setOrderLookupQuery(e.target.value)}
                  placeholder="Lookup ORD-... or email"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white w-56"
                />
              </div>

              <div className="space-y-4">
                {storefront.orders
                  .filter((o) => {
                    const q = orderLookupQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      o.orderNumber.toLowerCase().includes(q) ||
                      o.customerEmail.toLowerCase().includes(q) ||
                      (o.trackingNumber || '').toLowerCase().includes(q)
                    );
                  })
                  .map((ord) => {
                    const steps = ['pending', 'processing', 'shipped', 'delivered'];
                    const activeIdx = steps.indexOf(ord.fulfillmentStatus);
                    return (
                      <div
                        key={ord.id}
                        className="bg-white p-5 rounded-xl border border-slate-200 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-bold flex items-center gap-2">
                              <Package className="w-4 h-4 text-slate-500" />
                              <span>{ord.orderNumber}</span>
                              {ord.trackingNumber && (
                                <span className="text-xs font-mono text-slate-500">
                                  · {ord.trackingNumber}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {ord.customerName} · {ord.shippingAddress}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-sm font-bold">{formatPrice(ord.total)}</div>
                            <div className="text-[11px] text-slate-500">
                              Payment: {ord.paymentStatus} ({ord.paymentProvider})
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-2 pt-2">
                          {steps.map((step, idx) => (
                            <div
                              key={step}
                              className={`p-2 rounded-lg text-center text-[11px] font-medium border ${
                                idx <= activeIdx
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 border-slate-200 text-slate-400'
                              }`}
                            >
                              {step.charAt(0).toUpperCase() + step.slice(1)}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {page === 'contact' && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
                <h1 className="text-2xl font-bold">Contact {storefront.brandName}</h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Questions about sizing, wholesale orders, or delivery milestones? Reach our team directly.
                </p>
                <div className="space-y-2 text-xs text-slate-700 pt-2">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-slate-400" />
                    <span>{storefront.storeConfig.contactEmail}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-slate-400" />
                    <span>{storefront.storeConfig.supportPhone}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-slate-400" />
                    <span>{storefront.storeConfig.address}</span>
                  </div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setContactSent(true);
                  setContactForm({ name: '', email: '', subject: '', message: '' });
                }}
                className="bg-white p-6 rounded-xl border border-slate-200 space-y-3 text-xs"
              >
                <h2 className="text-base font-semibold">Send a Message</h2>
                {contactSent && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
                    Inquiry received — our support team will reply to your email shortly.
                  </div>
                )}
                <input
                  type="text"
                  required
                  placeholder="Your Name"
                  value={contactForm.name}
                  onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <input
                  type="email"
                  required
                  placeholder="Your Email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <input
                  type="text"
                  required
                  placeholder="Subject"
                  value={contactForm.subject}
                  onChange={(e) => setContactForm((f) => ({ ...f, subject: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <textarea
                  rows={4}
                  required
                  placeholder="How can we help?"
                  value={contactForm.message}
                  onChange={(e) => setContactForm((f) => ({ ...f, message: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold rounded-lg text-white"
                  style={{ backgroundColor: storefront.theme.primaryColor }}
                >
                  Send Inquiry
                </button>
              </form>
            </section>
          )}
        </div>

        {/* Storefront Footer */}
        <footer
          className="border-t border-slate-200 px-4 sm:px-6 py-8 text-xs text-slate-500"
          style={{ backgroundColor: storefront.theme.surfaceColor }}
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="font-semibold text-slate-900">{storefront.brandName}</span> ·{' '}
              {storefront.tagline}
            </div>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => setPage('catalog')} className="hover:underline">
                Shop
              </button>
              <button type="button" onClick={() => setPage('orders')} className="hover:underline">
                Track Order
              </button>
              <button type="button" onClick={() => setPage('contact')} className="hover:underline">
                Contact
              </button>
              <button type="button" onClick={onOpenAdminPanel} className="hover:underline">
                Owner Admin
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Slide-over Shopping Bag Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40">
          <div className="w-full max-w-md bg-white text-slate-900 h-full flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="font-semibold text-sm flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" />
                Shopping Bag ({totalBagCount})
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="text-center py-12 space-y-2 text-xs text-slate-500">
                  <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto" />
                  <div>Your bag is currently empty.</div>
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.key}
                    className="flex gap-3 pb-4 border-b border-slate-100 items-start"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-16 h-16 rounded-lg object-cover bg-slate-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      {Object.keys(item.selectedVariations).length > 0 && (
                        <div className="text-[11px] text-slate-500">
                          {Object.entries(item.selectedVariations)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ')}
                        </div>
                      )}
                      <div className="text-xs font-bold tabular-nums">
                        {formatPrice(item.unitPrice * item.quantity)}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((c) =>
                                  c.key === item.key ? { ...c, quantity: c.quantity - 1 } : c
                                )
                                .filter((c) => c.quantity > 0)
                            )
                          }
                          className="p-1 rounded border border-slate-200 hover:bg-slate-50"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs tabular-nums font-medium">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.map((c) =>
                                c.key === item.key ? { ...c, quantity: c.quantity + 1 } : c
                              )
                            )
                          }
                          className="p-1 rounded border border-slate-200 hover:bg-slate-50"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => prev.filter((c) => c.key !== item.key))}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="p-5 border-t border-slate-200 space-y-3 bg-slate-50 text-xs">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    placeholder="Promo code (e.g. WELCOME15)"
                    className="w-full pl-8 pr-2 py-2 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  className="px-3 py-2 font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-100"
                >
                  Apply
                </button>
              </div>
              {couponMessage && (
                <div
                  className={
                    couponMessage.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                  }
                >
                  {couponMessage.text}
                </div>
              )}

              <div className="space-y-1 tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatPrice(totals.subtotal)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatPrice(totals.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5" />
                    Shipping
                  </span>
                  <span>{totals.shipping === 0 ? 'Free' : formatPrice(totals.shipping)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Estimated Tax</span>
                  <span>{formatPrice(totals.tax)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200">
                  <span>Total</span>
                  <span>{formatPrice(totals.total)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  setCartOpen(false);
                  if (signedCustomer) {
                    setCheckoutForm({
                      name: signedCustomer.name,
                      email: signedCustomer.email,
                      phone: signedCustomer.phone,
                      address: signedCustomer.address,
                      city: signedCustomer.city,
                      postalCode: signedCustomer.postalCode,
                      country: signedCustomer.country,
                    });
                  }
                  setCheckoutStatus({ busy: false });
                  setPage('checkout');
                }}
                className="w-full py-2.5 px-4 font-semibold rounded-lg text-white disabled:opacity-50"
                style={{ backgroundColor: storefront.theme.primaryColor }}
              >
                Proceed to Checkout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
