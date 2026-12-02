import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  FulfillmentStatusType,
  PaymentStatusType,
  StoreCoupon,
  StoreCustomer,
  StoreOrder,
  StoreOrderItem,
  StoreProduct,
  StoreReview,
} from '../types';

function clampString(val: string | undefined, max: number): string {
  return (val ?? '').slice(0, max);
}

function makeSafeId(prefix: string, rawId?: string): string {
  if (rawId && /^[a-zA-Z0-9_-]{1,120}$/.test(rawId)) {
    return rawId;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function toIsoDate(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function sanitizeImageForFirestore(imageUrl: string): string {
  if (!imageUrl) return '';
  if (imageUrl.length <= 140_000) return imageUrl;
  return '';
}

export interface StorefrontCollectionBundle {
  products: StoreProduct[];
  orders: StoreOrder[];
  customers: StoreCustomer[];
  coupons: StoreCoupon[];
  reviews: StoreReview[];
}

export async function loadStorefrontCollections(
  uid: string,
  projectId: string
): Promise<StorefrontCollectionBundle> {
  const result: StorefrontCollectionBundle = {
    products: [],
    orders: [],
    customers: [],
    coupons: [],
    reviews: [],
  };

  try {
    const [prodSnap, ordSnap, custSnap, coupSnap, revSnap] = await Promise.all([
      getDocs(query(collection(db, 'projects', projectId, 'products'), where('ownerId', '==', uid))),
      getDocs(query(collection(db, 'projects', projectId, 'orders'), where('ownerId', '==', uid))),
      getDocs(query(collection(db, 'projects', projectId, 'customers'), where('ownerId', '==', uid))),
      getDocs(query(collection(db, 'projects', projectId, 'coupons'), where('ownerId', '==', uid))),
      getDocs(query(collection(db, 'projects', projectId, 'reviews'), where('ownerId', '==', uid))),
    ]);

    result.products = prodSnap.docs.map((d) => {
      const data = d.data();
      let variations = [];
      try {
        variations = JSON.parse(String(data.variationsJson || '[]'));
      } catch {
        variations = [];
      }
      return {
        id: String(data.id || d.id),
        title: String(data.title || ''),
        slug: String(data.slug || ''),
        description: String(data.description || ''),
        category: String(data.category || 'General'),
        price: Number(data.price || 0),
        discountPrice: data.discountPrice !== undefined ? Number(data.discountPrice) : null,
        stock: Number(data.stock || 0),
        sku: String(data.sku || ''),
        featured: Boolean(data.featured),
        rating: Number(data.rating || 5),
        reviewCount: Number(data.reviewCount || 0),
        variations: Array.isArray(variations) ? variations : [],
        imageUrl: String(data.imageUrl || ''),
        seoTitle: String(data.seoTitle || ''),
        seoDescription: String(data.seoDescription || ''),
        seoKeywords: String(data.seoKeywords || ''),
        createdAt: toIsoDate(data.createdAt),
        updatedAt: toIsoDate(data.updatedAt),
      };
    });

    result.orders = ordSnap.docs
      .map((d) => {
        const data = d.data();
        let items: StoreOrderItem[] = [];
        try {
          items = JSON.parse(String(data.itemsJson || '[]'));
        } catch {
          items = [];
        }
        return {
          id: String(data.id || d.id),
          orderNumber: String(data.orderNumber || ''),
          customerId: String(data.customerId || ''),
          customerName: String(data.customerName || ''),
          customerEmail: String(data.customerEmail || ''),
          shippingAddress: String(data.shippingAddress || ''),
          items: Array.isArray(items) ? items : [],
          subtotal: Number(data.subtotal || 0),
          discountAmount: Number(data.discountAmount || 0),
          couponCode: data.couponCode ? String(data.couponCode) : undefined,
          shippingAmount: Number(data.shippingAmount || 0),
          taxAmount: Number(data.taxAmount || 0),
          total: Number(data.total || 0),
          paymentProvider: data.paymentProvider || 'cod',
          paymentStatus: data.paymentStatus || 'awaiting_payment',
          paymentReference: data.paymentReference ? String(data.paymentReference) : undefined,
          fulfillmentStatus: data.fulfillmentStatus || 'pending',
          trackingNumber: data.trackingNumber ? String(data.trackingNumber) : undefined,
          createdAt: toIsoDate(data.createdAt),
          updatedAt: toIsoDate(data.updatedAt),
        } as StoreOrder;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    result.customers = custSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        name: String(data.name || ''),
        email: String(data.email || ''),
        phone: String(data.phone || ''),
        address: String(data.address || ''),
        city: String(data.city || ''),
        postalCode: String(data.postalCode || ''),
        country: String(data.country || ''),
        orderCount: Number(data.orderCount || 0),
        totalSpent: Number(data.totalSpent || 0),
        createdAt: toIsoDate(data.createdAt),
      };
    });

    result.coupons = coupSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        code: String(data.code || ''),
        discountType: data.discountType === 'fixed' ? 'fixed' : 'percent',
        value: Number(data.value || 0),
        minOrderAmount: Number(data.minOrderAmount || 0),
        active: Boolean(data.active),
        expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
      };
    });

    result.reviews = revSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        productId: String(data.productId || ''),
        authorName: String(data.authorName || ''),
        rating: Number(data.rating || 5),
        comment: String(data.comment || ''),
        verifiedPurchase: Boolean(data.verifiedPurchase),
        createdAt: toIsoDate(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `projects/${projectId}/products`);
  }

  return result;
}

export async function upsertStoreProduct(
  uid: string,
  projectId: string,
  product: StoreProduct,
  isNew: boolean
): Promise<StoreProduct> {
  const productId = makeSafeId('prod', product.id);
  const ref = doc(db, 'projects', projectId, 'products', productId);
  const payload = {
    id: productId,
    projectId,
    ownerId: uid,
    title: clampString(product.title || 'Untitled Product', 180),
    slug: clampString(product.slug || productId, 180),
    description: clampString(product.description, 4000),
    category: clampString(product.category || 'General', 80),
    price: Math.max(0, Number(product.price || 0)),
    ...(product.discountPrice && product.discountPrice > 0
      ? { discountPrice: Number(product.discountPrice) }
      : {}),
    stock: Math.max(0, Math.round(Number(product.stock || 0))),
    sku: clampString(product.sku || '', 80),
    featured: Boolean(product.featured),
    rating: Math.min(5, Math.max(0, Number(product.rating || 4.8))),
    reviewCount: Math.max(0, Math.round(Number(product.reviewCount || 0))),
    variationsJson: clampString(JSON.stringify(product.variations || []), 16000),
    imageUrl: sanitizeImageForFirestore(product.imageUrl),
    seoTitle: clampString(product.seoTitle || product.title, 180),
    seoDescription: clampString(product.seoDescription || product.description, 400),
    seoKeywords: clampString(product.seoKeywords || '', 400),
  };

  try {
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: payload.title,
        slug: payload.slug,
        description: payload.description,
        category: payload.category,
        price: payload.price,
        ...(payload.discountPrice !== undefined ? { discountPrice: payload.discountPrice } : {}),
        stock: payload.stock,
        sku: payload.sku,
        featured: payload.featured,
        rating: payload.rating,
        reviewCount: payload.reviewCount,
        variationsJson: payload.variationsJson,
        imageUrl: payload.imageUrl,
        seoTitle: payload.seoTitle,
        seoDescription: payload.seoDescription,
        seoKeywords: payload.seoKeywords,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}/products/${productId}`);
  }

  return { ...product, id: productId };
}

export async function deleteStoreProduct(projectId: string, productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/products/${productId}`);
  }
}

export async function createStoreOrderInFirestore(
  uid: string,
  projectId: string,
  order: StoreOrder
): Promise<StoreOrder> {
  const orderId = makeSafeId('ord', order.id);
  const ref = doc(db, 'projects', projectId, 'orders', orderId);
  try {
    await setDoc(ref, {
      id: orderId,
      projectId,
      ownerId: uid,
      orderNumber: clampString(order.orderNumber, 64),
      customerId: clampString(order.customerId, 128),
      customerName: clampString(order.customerName, 120),
      customerEmail: clampString(order.customerEmail, 180),
      shippingAddress: clampString(order.shippingAddress, 500),
      itemsJson: clampString(JSON.stringify(order.items), 64000),
      subtotal: Math.max(0, Number(order.subtotal)),
      discountAmount: Math.max(0, Number(order.discountAmount)),
      ...(order.couponCode ? { couponCode: clampString(order.couponCode, 64) } : {}),
      shippingAmount: Math.max(0, Number(order.shippingAmount)),
      taxAmount: Math.max(0, Number(order.taxAmount)),
      total: Math.max(0, Number(order.total)),
      paymentProvider: order.paymentProvider,
      paymentStatus: order.paymentStatus,
      ...(order.paymentReference ? { paymentReference: clampString(order.paymentReference, 200) } : {}),
      fulfillmentStatus: order.fulfillmentStatus,
      ...(order.trackingNumber ? { trackingNumber: clampString(order.trackingNumber, 120) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/orders/${orderId}`);
  }
  return { ...order, id: orderId };
}

export async function updateStoreOrderStatusInFirestore(
  projectId: string,
  orderId: string,
  updates: {
    fulfillmentStatus?: FulfillmentStatusType;
    paymentStatus?: PaymentStatusType;
    paymentReference?: string;
    trackingNumber?: string;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'projects', projectId, 'orders', orderId), {
      ...(updates.fulfillmentStatus ? { fulfillmentStatus: updates.fulfillmentStatus } : {}),
      ...(updates.paymentStatus ? { paymentStatus: updates.paymentStatus } : {}),
      ...(updates.paymentReference !== undefined
        ? { paymentReference: clampString(updates.paymentReference, 200) }
        : {}),
      ...(updates.trackingNumber !== undefined
        ? { trackingNumber: clampString(updates.trackingNumber, 120) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/orders/${orderId}`);
  }
}

export async function upsertStoreCustomerInFirestore(
  uid: string,
  projectId: string,
  customer: StoreCustomer,
  isNew: boolean
): Promise<StoreCustomer> {
  const customerId = makeSafeId('cust', customer.id);
  const ref = doc(db, 'projects', projectId, 'customers', customerId);
  try {
    const baseData = {
      name: clampString(customer.name, 120),
      email: clampString(customer.email, 180),
      phone: clampString(customer.phone, 40),
      address: clampString(customer.address, 300),
      city: clampString(customer.city, 100),
      postalCode: clampString(customer.postalCode, 32),
      country: clampString(customer.country, 80),
      orderCount: Math.max(0, Math.round(customer.orderCount)),
      totalSpent: Math.max(0, Number(customer.totalSpent)),
    };
    if (isNew) {
      await setDoc(ref, {
        id: customerId,
        projectId,
        ownerId: uid,
        ...baseData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...baseData,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}/customers/${customerId}`);
  }
  return { ...customer, id: customerId };
}

export async function upsertStoreCouponInFirestore(
  uid: string,
  projectId: string,
  coupon: StoreCoupon,
  isNew: boolean
): Promise<StoreCoupon> {
  const couponId = makeSafeId('coup', coupon.id);
  const ref = doc(db, 'projects', projectId, 'coupons', couponId);
  try {
    const baseData = {
      code: clampString(coupon.code.toUpperCase(), 40),
      discountType: coupon.discountType,
      value: Math.max(0, Number(coupon.value)),
      minOrderAmount: Math.max(0, Number(coupon.minOrderAmount)),
      active: Boolean(coupon.active),
      ...(coupon.expiresAt ? { expiresAt: clampString(coupon.expiresAt, 40) } : {}),
    };
    if (isNew) {
      await setDoc(ref, {
        id: couponId,
        projectId,
        ownerId: uid,
        ...baseData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...baseData,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}/coupons/${couponId}`);
  }
  return { ...coupon, id: couponId };
}

export async function deleteStoreCouponInFirestore(projectId: string, couponId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'coupons', couponId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/coupons/${couponId}`);
  }
}

export async function createStoreReviewInFirestore(
  uid: string,
  projectId: string,
  review: StoreReview
): Promise<StoreReview> {
  const reviewId = makeSafeId('rev', review.id);
  try {
    await setDoc(doc(db, 'projects', projectId, 'reviews', reviewId), {
      id: reviewId,
      projectId,
      ownerId: uid,
      productId: clampString(review.productId, 128),
      authorName: clampString(review.authorName, 120),
      rating: Math.min(5, Math.max(1, Number(review.rating))),
      comment: clampString(review.comment, 2000),
      verifiedPurchase: Boolean(review.verifiedPurchase),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/reviews/${reviewId}`);
  }
  return { ...review, id: reviewId };
}

export async function seedStorefrontCollectionsInFirestore(
  uid: string,
  projectId: string,
  bundle: {
    products: StoreProduct[];
    coupons: StoreCoupon[];
    reviews: StoreReview[];
  }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const prod of bundle.products.slice(0, 20)) {
      const id = makeSafeId('prod', prod.id);
      batch.set(doc(db, 'projects', projectId, 'products', id), {
        id,
        projectId,
        ownerId: uid,
        title: clampString(prod.title, 180),
        slug: clampString(prod.slug || id, 180),
        description: clampString(prod.description, 4000),
        category: clampString(prod.category, 80),
        price: Math.max(0, Number(prod.price)),
        ...(prod.discountPrice ? { discountPrice: Number(prod.discountPrice) } : {}),
        stock: Math.max(0, Math.round(Number(prod.stock))),
        sku: clampString(prod.sku, 80),
        featured: Boolean(prod.featured),
        rating: Math.min(5, Math.max(0, Number(prod.rating || 4.8))),
        reviewCount: Math.max(0, Math.round(Number(prod.reviewCount || 0))),
        variationsJson: clampString(JSON.stringify(prod.variations || []), 16000),
        imageUrl: sanitizeImageForFirestore(prod.imageUrl),
        seoTitle: clampString(prod.seoTitle || prod.title, 180),
        seoDescription: clampString(prod.seoDescription || prod.description, 400),
        seoKeywords: clampString(prod.seoKeywords || '', 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const coup of bundle.coupons.slice(0, 10)) {
      const id = makeSafeId('coup', coup.id);
      batch.set(doc(db, 'projects', projectId, 'coupons', id), {
        id,
        projectId,
        ownerId: uid,
        code: clampString(coup.code.toUpperCase(), 40),
        discountType: coup.discountType,
        value: Math.max(0, Number(coup.value)),
        minOrderAmount: Math.max(0, Number(coup.minOrderAmount)),
        active: Boolean(coup.active),
        ...(coup.expiresAt ? { expiresAt: clampString(coup.expiresAt, 40) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const rev of bundle.reviews.slice(0, 20)) {
      const id = makeSafeId('rev', rev.id);
      batch.set(doc(db, 'projects', projectId, 'reviews', id), {
        id,
        projectId,
        ownerId: uid,
        productId: clampString(rev.productId, 128),
        authorName: clampString(rev.authorName, 120),
        rating: Math.min(5, Math.max(1, Number(rev.rating))),
        comment: clampString(rev.comment, 2000),
        verifiedPurchase: Boolean(rev.verifiedPurchase),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}/products`);
  }
}
