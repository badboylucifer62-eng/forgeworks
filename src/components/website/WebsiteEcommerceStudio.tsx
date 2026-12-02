import React, { useEffect, useMemo, useState } from 'react';
import {
  Code,
  Globe,
  LayoutTemplate,
  Monitor,
  Package,
  ShieldCheck,
  Smartphone,
  Tablet,
} from 'lucide-react';
import type {
  AiModelId,
  FulfillmentStatusType,
  PaymentGatewayConfig,
  ProjectFile,
  StoreCoupon,
  StoreCustomer,
  StoreOrder,
  StoreProduct,
  StoreReview,
  StructuredStorefront,
} from '../../types';
import {
  createStoreOrderInFirestore,
  createStoreReviewInFirestore,
  deleteStoreCouponInFirestore,
  deleteStoreProduct,
  loadStorefrontCollections,
  seedStorefrontCollectionsInFirestore,
  updateStoreOrderStatusInFirestore,
  upsertStoreCouponInFirestore,
  upsertStoreCustomerInFirestore,
  upsertStoreProduct,
} from '../../services/ecommerceStore';
import { fetchPaymentConfig } from '../../services/aiClient';
import { buildPreviewHtml } from '../../utils/previewBundler';
import { compileStorefrontToFiles, parseStorefrontFromFiles } from '../../utils/storefrontCompiler';
import { createDefaultStorefront } from '../../utils/storefrontTemplates';
import { StorefrontLiveView } from './StorefrontLiveView';
import { DesignDragDropEditor } from './DesignDragDropEditor';
import { ProductManagerPanel } from './ProductManagerPanel';
import { StoreAdminDashboard } from './StoreAdminDashboard';

interface WebsiteEcommerceStudioProps {
  projectId: string;
  ownerId: string;
  isSignedIn: boolean;
  isLocalDraft?: boolean;
  projectTitle: string;
  files: ProjectFile[];
  entryPreviewFile: string;
  preferredModel?: AiModelId;
  onSyncStorefrontFiles: (nextFiles: ProjectFile[], debounce?: boolean) => void;
}

export const WebsiteEcommerceStudio: React.FC<WebsiteEcommerceStudioProps> = ({
  projectId,
  ownerId,
  isSignedIn,
  isLocalDraft,
  projectTitle,
  files,
  entryPreviewFile,
  preferredModel,
  onSyncStorefrontFiles,
}) => {
  const [studioMode, setStudioMode] = useState<'storefront' | 'design' | 'products' | 'admin' | 'raw'>(
    'storefront'
  );
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [paymentConfig, setPaymentConfig] = useState<PaymentGatewayConfig>({
    stripeConfigured: false,
    razorpayConfigured: false,
    razorpayKeyId: null,
  });

  const parsedStorefront = useMemo(() => parseStorefrontFromFiles(files), [files]);
  const [storefront, setStorefront] = useState<StructuredStorefront>(() => {
    return (
      parsedStorefront ||
      createDefaultStorefront('ecommerce', {
        brandName: projectTitle || 'Atelier Store',
      })
    );
  });

  // Sync local state if storefront.json changes via AI chat modification or snapshot restore
  useEffect(() => {
    if (parsedStorefront) {
      setStorefront(parsedStorefront);
    }
  }, [parsedStorefront]);

  // Fetch server payment configuration
  useEffect(() => {
    fetchPaymentConfig()
      .then(setPaymentConfig)
      .catch(() => {
        // Non-blocking
      });
  }, []);

  // Load or seed Firestore storefront subcollections when signed in to a cloud project
  useEffect(() => {
    if (!isSignedIn || isLocalDraft || !ownerId || ownerId === 'local') return;
    let active = true;
    loadStorefrontCollections(ownerId, projectId)
      .then(async (bundle) => {
        if (!active) return;
        const hasCloudData =
          bundle.products.length > 0 ||
          bundle.orders.length > 0 ||
          bundle.coupons.length > 0;
        if (hasCloudData) {
          setStorefront((prev) => ({
            ...prev,
            products: bundle.products.length > 0 ? bundle.products : prev.products,
            orders: bundle.orders.length > 0 ? bundle.orders : prev.orders,
            customers: bundle.customers.length > 0 ? bundle.customers : prev.customers,
            coupons: bundle.coupons.length > 0 ? bundle.coupons : prev.coupons,
            reviews: bundle.reviews.length > 0 ? bundle.reviews : prev.reviews,
          }));
        } else {
          await seedStorefrontCollectionsInFirestore(ownerId, projectId, {
            products: storefront.products,
            coupons: storefront.coupons,
            reviews: storefront.reviews,
          });
        }
      })
      .catch(() => {
        // Handled cleanly; falls back to storefront.json state
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, ownerId, isSignedIn, isLocalDraft]);

  const commitStorefront = (next: StructuredStorefront, debounce = false) => {
    setStorefront(next);
    const compiled = compileStorefrontToFiles(next, files);
    onSyncStorefrontFiles(compiled, debounce);
  };

  const canUseCloudSubcollections =
    isSignedIn && !isLocalDraft && Boolean(ownerId) && ownerId !== 'local';

  const handleSaveProduct = async (product: StoreProduct, isNew: boolean) => {
    let saved = product;
    if (canUseCloudSubcollections) {
      saved = await upsertStoreProduct(ownerId, projectId, product, isNew);
    }
    const nextProducts = isNew
      ? [saved, ...storefront.products]
      : storefront.products.map((p) => (p.id === saved.id ? saved : p));
    commitStorefront({ ...storefront, products: nextProducts });
  };

  const handleDeleteProduct = async (productId: string) => {
    if (canUseCloudSubcollections) {
      await deleteStoreProduct(projectId, productId);
    }
    commitStorefront({
      ...storefront,
      products: storefront.products.filter((p) => p.id !== productId),
    });
  };

  const handlePlaceOrder = async (order: StoreOrder, customer: StoreCustomer) => {
    let savedOrder = order;
    let savedCustomer = customer;
    if (canUseCloudSubcollections) {
      const existingCust = storefront.customers.some((c) => c.id === customer.id);
      savedCustomer = await upsertStoreCustomerInFirestore(
        ownerId,
        projectId,
        customer,
        !existingCust
      );
      savedOrder = await createStoreOrderInFirestore(ownerId, projectId, {
        ...order,
        customerId: savedCustomer.id,
      });
    }

    const updatedProducts = storefront.products.map((p) => {
      const orderedItem = order.items.find((i) => i.productId === p.id);
      if (!orderedItem) return p;
      const nextStock = Math.max(0, p.stock - orderedItem.quantity);
      const updatedProd = { ...p, stock: nextStock };
      if (canUseCloudSubcollections) {
        void upsertStoreProduct(ownerId, projectId, updatedProd, false);
      }
      return updatedProd;
    });

    const nextCustomers = storefront.customers.some((c) => c.id === savedCustomer.id)
      ? storefront.customers.map((c) => (c.id === savedCustomer.id ? savedCustomer : c))
      : [savedCustomer, ...storefront.customers];

    commitStorefront({
      ...storefront,
      products: updatedProducts,
      customers: nextCustomers,
      orders: [savedOrder, ...storefront.orders],
    });
  };

  const handleRegisterCustomer = async (customer: StoreCustomer) => {
    let saved = customer;
    if (canUseCloudSubcollections) {
      saved = await upsertStoreCustomerInFirestore(ownerId, projectId, customer, true);
    }
    commitStorefront({
      ...storefront,
      customers: [saved, ...storefront.customers],
    });
  };

  const handleAddReview = async (review: StoreReview) => {
    let saved = review;
    if (canUseCloudSubcollections) {
      saved = await createStoreReviewInFirestore(ownerId, projectId, review);
    }
    const nextReviews = [saved, ...storefront.reviews];
    const prodRevs = nextReviews.filter((r) => r.productId === review.productId);
    const avg =
      prodRevs.reduce((s, r) => s + r.rating, 0) / Math.max(1, prodRevs.length);
    const nextProducts = storefront.products.map((p) =>
      p.id === review.productId
        ? { ...p, rating: Number(avg.toFixed(1)), reviewCount: prodRevs.length }
        : p
    );
    commitStorefront({ ...storefront, reviews: nextReviews, products: nextProducts });
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    fulfillmentStatus: FulfillmentStatusType,
    trackingNumber: string
  ) => {
    if (canUseCloudSubcollections) {
      await updateStoreOrderStatusInFirestore(projectId, orderId, {
        fulfillmentStatus,
        trackingNumber,
      });
    }
    commitStorefront({
      ...storefront,
      orders: storefront.orders.map((o) =>
        o.id === orderId
          ? { ...o, fulfillmentStatus, trackingNumber, updatedAt: new Date().toISOString() }
          : o
      ),
    });
  };

  const handleSaveCoupon = async (coupon: StoreCoupon, isNew: boolean) => {
    let saved = coupon;
    if (canUseCloudSubcollections) {
      saved = await upsertStoreCouponInFirestore(ownerId, projectId, coupon, isNew);
    }
    const nextCoupons = isNew
      ? [saved, ...storefront.coupons]
      : storefront.coupons.map((c) => (c.id === saved.id ? saved : c));
    commitStorefront({ ...storefront, coupons: nextCoupons });
  };

  const handleDeleteCoupon = async (couponId: string) => {
    if (canUseCloudSubcollections) {
      await deleteStoreCouponInFirestore(projectId, couponId);
    }
    commitStorefront({
      ...storefront,
      coupons: storefront.coupons.filter((c) => c.id !== couponId),
    });
  };

  const rawSrcDoc = useMemo(
    () => buildPreviewHtml(files, entryPreviewFile),
    [files, entryPreviewFile]
  );

  return (
    <div className="h-full flex flex-col bg-slate-100 dark:bg-slate-950">
      {/* Website Studio Toolbar */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
          {[
            { id: 'storefront', label: 'Live Storefront', icon: Globe },
            { id: 'design', label: 'Design & Drag-Drop', icon: LayoutTemplate },
            { id: 'products', label: 'Products & AI', icon: Package },
            { id: 'admin', label: 'Admin Dashboard', icon: ShieldCheck },
            { id: 'raw', label: 'HTML Output', icon: Code },
          ].map((item) => {
            const Icon = item.icon;
            const active = studioMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStudioMode(item.id as typeof studioMode)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {!parsedStorefront && (
            <button
              type="button"
              onClick={() => commitStorefront(storefront)}
              className="px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Sync Studio to Project Files
            </button>
          )}

          {(studioMode === 'storefront' || studioMode === 'raw') && (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                title="Desktop"
                className={`p-1.5 rounded-md ${
                  viewport === 'desktop'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('tablet')}
                title="Tablet"
                className={`p-1.5 rounded-md ${
                  viewport === 'tablet'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                title="Mobile"
                className={`p-1.5 rounded-md ${
                  viewport === 'mobile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Active Mode Canvas */}
      <div className="flex-1 min-h-0">
        {studioMode === 'storefront' && (
          <StorefrontLiveView
            projectId={projectId}
            storefront={storefront}
            viewport={viewport}
            paymentConfig={paymentConfig}
            onPlaceOrder={handlePlaceOrder}
            onRegisterCustomer={handleRegisterCustomer}
            onAddReview={handleAddReview}
            onOpenAdminPanel={() => setStudioMode('admin')}
          />
        )}

        {studioMode === 'design' && (
          <DesignDragDropEditor
            storefront={storefront}
            onChangeStorefront={(next) => commitStorefront(next, true)}
          />
        )}

        {studioMode === 'products' && (
          <ProductManagerPanel
            storefront={storefront}
            preferredModel={preferredModel}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
          />
        )}

        {studioMode === 'admin' && (
          <StoreAdminDashboard
            storefront={storefront}
            paymentConfig={paymentConfig}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onSaveCoupon={handleSaveCoupon}
            onDeleteCoupon={handleDeleteCoupon}
            onQuickStockChange={(prod, delta) =>
              handleSaveProduct({ ...prod, stock: Math.max(0, prod.stock + delta) }, false)
            }
            onUpdateStoreSettings={(patch) =>
              commitStorefront(
                { ...storefront, storeConfig: { ...storefront.storeConfig, ...patch } },
                true
              )
            }
            onSwitchToProductsTab={() => setStudioMode('products')}
          />
        )}

        {studioMode === 'raw' && (
          <div className="h-full overflow-auto p-4 flex justify-center">
            <iframe
              title="Compiled HTML Output"
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
              srcDoc={rawSrcDoc}
              className={`${
                viewport === 'desktop'
                  ? 'w-full h-full'
                  : viewport === 'tablet'
                    ? 'w-[768px] max-w-full h-full'
                    : 'w-[390px] max-w-full h-full'
              } bg-white border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm`}
            />
          </div>
        )}
      </div>
    </div>
  );
};
