import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Package,
  Plus,
  Settings,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  FulfillmentStatusType,
  PaymentGatewayConfig,
  StoreCoupon,
  StoreProduct,
  StructuredStorefront,
} from '../../types';

interface StoreAdminDashboardProps {
  storefront: StructuredStorefront;
  paymentConfig: PaymentGatewayConfig;
  onUpdateOrderStatus: (
    orderId: string,
    fulfillmentStatus: FulfillmentStatusType,
    trackingNumber: string
  ) => Promise<void> | void;
  onSaveCoupon: (coupon: StoreCoupon, isNew: boolean) => Promise<void> | void;
  onDeleteCoupon: (couponId: string) => Promise<void> | void;
  onQuickStockChange: (product: StoreProduct, delta: number) => Promise<void> | void;
  onUpdateStoreSettings: (patch: Partial<StructuredStorefront['storeConfig']>) => void;
  onSwitchToProductsTab: () => void;
}

export const StoreAdminDashboard: React.FC<StoreAdminDashboardProps> = ({
  storefront,
  paymentConfig,
  onUpdateOrderStatus,
  onSaveCoupon,
  onDeleteCoupon,
  onQuickStockChange,
  onUpdateStoreSettings,
  onSwitchToProductsTab,
}) => {
  const [adminTab, setAdminTab] = useState<'analytics' | 'orders' | 'customers' | 'coupons' | 'settings'>(
    'analytics'
  );
  const [newCoupon, setNewCoupon] = useState({
    code: '',
    discountType: 'percent' as 'percent' | 'fixed',
    value: 10,
    minOrderAmount: 50,
    expiresAt: '2027-12-31',
  });

  const sym = storefront.storeConfig.currencySymbol || '$';

  const metrics = useMemo(() => {
    const totalRevenue = storefront.orders.reduce((s, o) => s + o.total, 0);
    const totalOrders = storefront.orders.length;
    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
    const lowStockCount = storefront.products.filter((p) => p.stock <= 5).length;
    const totalInventoryUnits = storefront.products.reduce((s, p) => s + p.stock, 0);
    return {
      totalRevenue,
      totalOrders,
      avgOrderValue,
      lowStockCount,
      totalInventoryUnits,
      customerCount: storefront.customers.length,
    };
  }, [storefront.orders, storefront.products, storefront.customers]);

  const categoryRevenue = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of storefront.products) {
      if (!map.has(p.category)) map.set(p.category, 0);
    }
    for (const ord of storefront.orders) {
      for (const item of ord.items) {
        const prod = storefront.products.find((p) => p.id === item.productId);
        const cat = prod?.category || 'General';
        map.set(cat, (map.get(cat) || 0) + item.price * item.quantity);
      }
    }
    const entries = Array.from(map.entries());
    const max = Math.max(1, ...entries.map(([, v]) => v));
    return entries.map(([label, value]) => ({ label, value, pct: Math.round((value / max) * 100) }));
  }, [storefront.products, storefront.orders]);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCoupon.code.trim()) return;
    await onSaveCoupon(
      {
        id: `coup_${Date.now().toString(36)}`,
        code: newCoupon.code.trim().toUpperCase(),
        discountType: newCoupon.discountType,
        value: Math.max(1, Number(newCoupon.value)),
        minOrderAmount: Math.max(0, Number(newCoupon.minOrderAmount)),
        active: true,
        expiresAt: newCoupon.expiresAt,
      },
      true
    );
    setNewCoupon({ code: '', discountType: 'percent', value: 10, minOrderAmount: 50, expiresAt: '2027-12-31' });
  };

  return (
    <div className="h-full overflow-y-auto p-5 sm:p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Admin Navigation Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {[
              { id: 'analytics', label: 'Analytics & Inventory', icon: BarChart3 },
              { id: 'orders', label: `Orders (${storefront.orders.length})`, icon: Package },
              { id: 'customers', label: `Customers (${storefront.customers.length})`, icon: Users },
              { id: 'coupons', label: `Discounts (${storefront.coupons.length})`, icon: Tag },
              { id: 'settings', label: 'Store & Gateways', icon: Settings },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = adminTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAdminTab(tab.id as typeof adminTab)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onSwitchToProductsTab}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            Manage Products & AI Generator
          </button>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500">Gross Revenue</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {sym}
              {metrics.totalRevenue.toFixed(2)}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Orders</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {metrics.totalOrders}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Avg {sym}
              {metrics.avgOrderValue.toFixed(2)}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500">Registered Customers</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {metrics.customerCount}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500">Inventory Units</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {metrics.totalInventoryUnits}
            </div>
            {metrics.lowStockCount > 0 && (
              <div className="text-[11px] text-amber-600 mt-0.5 tabular-nums">
                {metrics.lowStockCount} low-stock SKU(s)
              </div>
            )}
          </div>
        </div>

        {adminTab === 'analytics' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Revenue by Category Bar Chart */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sales Breakdown by Category
              </h3>
              <div className="space-y-3">
                {categoryRevenue.map((row) => (
                  <div key={row.label} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {row.label}
                      </span>
                      <span className="tabular-nums text-slate-500">
                        {sym}
                        {row.value.toFixed(2)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full"
                        style={{ width: `${Math.max(4, row.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Quick Inventory Controls */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quick Inventory Management
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {storefront.products.map((prod) => (
                  <div key={prod.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {prod.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">{prod.sku}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onQuickStockChange(prod, -1)}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700"
                      >
                        -1
                      </button>
                      <span
                        className={`w-10 text-center font-semibold tabular-nums ${
                          prod.stock <= 5 ? 'text-amber-600' : ''
                        }`}
                      >
                        {prod.stock}
                      </span>
                      <button
                        type="button"
                        onClick={() => onQuickStockChange(prod, 5)}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700"
                      >
                        +5
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {adminTab === 'orders' && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-4 font-medium">Order</th>
                    <th className="py-2.5 px-4 font-medium">Customer</th>
                    <th className="py-2.5 px-4 font-medium">Payment</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total</th>
                    <th className="py-2.5 px-4 font-medium">Fulfillment</th>
                    <th className="py-2.5 px-4 font-medium">Tracking #</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {storefront.orders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="py-2.5 px-4 font-semibold">{ord.orderNumber}</td>
                      <td className="py-2.5 px-4">
                        <div>{ord.customerName}</div>
                        <div className="text-[11px] text-slate-400">{ord.customerEmail}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        {ord.paymentStatus} ({ord.paymentProvider})
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                        {sym}
                        {ord.total.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          value={ord.fulfillmentStatus}
                          onChange={(e) =>
                            onUpdateOrderStatus(
                              ord.id,
                              e.target.value as FulfillmentStatusType,
                              ord.trackingNumber || ''
                            )
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="pending">Pending</option>
                          <option value="processing">Processing</option>
                          <option value="shipped">Shipped</option>
                          <option value="delivered">Delivered</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          defaultValue={ord.trackingNumber || ''}
                          onBlur={(e) =>
                            onUpdateOrderStatus(ord.id, ord.fulfillmentStatus, e.target.value)
                          }
                          placeholder="Enter tracking..."
                          className="px-2 py-1 font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 w-36"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {adminTab === 'customers' && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-4 font-medium">Customer</th>
                    <th className="py-2.5 px-4 font-medium">Email</th>
                    <th className="py-2.5 px-4 font-medium">Location</th>
                    <th className="py-2.5 px-4 font-medium text-right">Orders</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Spent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {storefront.customers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-4 font-semibold">{c.name}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{c.email}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        {[c.city, c.country].filter(Boolean).join(', ') || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{c.orderCount}</td>
                      <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                        {sym}
                        {c.totalSpent.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {adminTab === 'coupons' && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 text-xs">
            <form onSubmit={handleCreateCoupon} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="text"
                required
                value={newCoupon.code}
                onChange={(e) => setNewCoupon((c) => ({ ...c, code: e.target.value.toUpperCase() }))}
                placeholder="Code (e.g. SPRING20)"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <select
                value={newCoupon.discountType}
                onChange={(e) =>
                  setNewCoupon((c) => ({
                    ...c,
                    discountType: e.target.value as 'percent' | 'fixed',
                  }))
                }
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="percent">Percent (%)</option>
                <option value="fixed">Fixed Amount ({sym})</option>
              </select>
              <input
                type="number"
                min={1}
                value={newCoupon.value}
                onChange={(e) => setNewCoupon((c) => ({ ...c, value: Number(e.target.value) }))}
                placeholder="Value"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="number"
                min={0}
                value={newCoupon.minOrderAmount}
                onChange={(e) =>
                  setNewCoupon((c) => ({ ...c, minOrderAmount: Number(e.target.value) }))
                }
                placeholder="Min Order"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Coupon
              </button>
            </form>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {storefront.coupons.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-mono font-bold text-sm">{c.code}</span>
                    <span className="ml-3 text-slate-500">
                      {c.discountType === 'percent' ? `${c.value}% off` : `${sym}${c.value} off`} · Min
                      order {sym}
                      {c.minOrderAmount}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveCoupon({ ...c, active: !c.active }, false)}
                      className={`px-2.5 py-1 rounded border ${
                        c.active
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 text-slate-500'
                      }`}
                    >
                      {c.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCoupon(c.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {adminTab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold">Tax, Shipping & Store Details</h3>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium">Currency</span>
                  <select
                    value={storefront.storeConfig.currency}
                    onChange={(e) => {
                      const curr = e.target.value as 'USD' | 'INR' | 'EUR' | 'GBP';
                      const symMap = { USD: '$', INR: '₹', EUR: '€', GBP: '£' };
                      onUpdateStoreSettings({ currency: curr, currencySymbol: symMap[curr] });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="INR">INR (₹)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Tax Rate (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.1"
                    value={storefront.storeConfig.taxRatePercent}
                    onChange={(e) =>
                      onUpdateStoreSettings({ taxRatePercent: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Flat Shipping ({sym})</span>
                  <input
                    type="number"
                    min={0}
                    value={storefront.storeConfig.flatShippingRate}
                    onChange={(e) =>
                      onUpdateStoreSettings({ flatShippingRate: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Free Shipping Threshold ({sym})</span>
                  <input
                    type="number"
                    min={0}
                    value={storefront.storeConfig.freeShippingThreshold}
                    onChange={(e) =>
                      onUpdateStoreSettings({ freeShippingThreshold: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="font-medium">Support Email</span>
                  <input
                    type="email"
                    value={storefront.storeConfig.contactEmail}
                    onChange={(e) => onUpdateStoreSettings({ contactEmail: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold">Payment Gateways Status</h3>
              <div className="space-y-3">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold flex items-center gap-1.5">
                      {paymentConfig.stripeConfigured ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      )}
                      Stripe Checkout
                    </div>
                    <p className="text-slate-500 mt-1">
                      {paymentConfig.stripeConfigured
                        ? 'STRIPE_SECRET_KEY detected on server.'
                        : 'Set STRIPE_SECRET_KEY in environment secrets to enable live card checkout.'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={storefront.storeConfig.stripeEnabled}
                    onChange={(e) => onUpdateStoreSettings({ stripeEnabled: e.target.checked })}
                  />
                </div>

                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold flex items-center gap-1.5">
                      {paymentConfig.razorpayConfigured ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      )}
                      Razorpay
                    </div>
                    <p className="text-slate-500 mt-1">
                      {paymentConfig.razorpayConfigured
                        ? 'RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET active on server.'
                        : 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in environment secrets.'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={storefront.storeConfig.razorpayEnabled}
                    onChange={(e) => onUpdateStoreSettings({ razorpayEnabled: e.target.checked })}
                  />
                </div>

                <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">Cash on Delivery / Pay on Invoice</div>
                    <div className="text-slate-500">Creates unpaid pending_cod orders for tracking.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={storefront.storeConfig.codEnabled}
                    onChange={(e) => onUpdateStoreSettings({ codEnabled: e.target.checked })}
                  />
                </label>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
