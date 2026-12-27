import { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { SELCOM_PAYMENT_LABEL } from '../constants/payment';
import { formatMoney, getDictionary } from '../i18n/translations';
import { firestoreRepository } from '../services/firestoreRepository';
import {
  CustomerOrder,
  CustomerOrderStatus,
  Language,
  StaffUser,
} from '../types/database';
import { formatQuantity } from '../utils/unitHelpers';
import { DeliveryMapPreview } from './DeliveryMapPreview';
import { OrderChatPanel } from './OrderChatPanel';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

interface OrdersModuleProps {
  lang: Language;
  orders: CustomerOrder[];
  currentStaff: StaffUser;
  staffUsers?: StaffUser[];
  canManage: boolean;
  canChat: boolean;
  onOrderProcessed?: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type OrderFilter = 'all' | CustomerOrderStatus;

export function OrdersModule({
  lang,
  orders,
  currentStaff,
  staffUsers = [],
  canManage,
  canChat,
  onOrderProcessed,
  onNotify,
}: OrdersModuleProps) {
  const t = getDictionary(lang);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [staffNoteDraft, setStaffNoteDraft] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CustomerOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [detailTab, setDetailTab] = useState<'details' | 'chat'>('details');

  const counts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let completed = 0;
    let rejected = 0;
    for (const o of orders) {
      if (o.status === 'pending') pending += 1;
      else if (o.status === 'processing' || o.status === 'in_transit') active += 1;
      else if (o.status === 'completed') completed += 1;
      else if (o.status === 'rejected') rejected += 1;
    }
    return { pending, active, completed, rejected };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (filter === 'all') return orders;
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  const selectedOrder = useMemo(() => {
    if (selectedId) {
      const found = filteredOrders.find((o) => o.id === selectedId);
      if (found) return found;
    }
    return filteredOrders[0] ?? null;
  }, [filteredOrders, selectedId]);

  const getOrderStatusLabel = (order: CustomerOrder, status: CustomerOrderStatus) =>
    status === 'in_transit' && order.fulfillment_type === 'pickup'
      ? t.orders.statusReadyPickup
      : t.orders.statuses[status];

  const handleStatusChange = async (
    order: CustomerOrder,
    nextStatus: CustomerOrderStatus,
    opts?: { staffNote?: string; rejectionReason?: string }
  ) => {
    if (!canManage) return;
    setUpdatingId(order.id);
    try {
      await firestoreRepository.updateOrderStatus(order.id, nextStatus, currentStaff, opts);
      await onOrderProcessed?.();
      onNotify(
        'success',
        t.orders.statusUpdated.replace('{status}', getOrderStatusLabel(order, nextStatus))
      );
      if (opts?.staffNote !== undefined) {
        setStaffNoteDraft('');
      }
      if (rejectTarget?.id === order.id) {
        setRejectTarget(null);
        setRejectReason('');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setUpdatingId(null);
    }
  };

  const formatDateTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const filterTabs: { id: OrderFilter; label: string }[] = [
    { id: 'all', label: `${t.orders.filterAll} (${orders.length})` },
    { id: 'pending', label: t.orders.statuses.pending },
    { id: 'processing', label: t.orders.statuses.processing },
    { id: 'in_transit', label: t.orders.statuses.in_transit },
    { id: 'completed', label: t.orders.statuses.completed },
    { id: 'rejected', label: t.orders.statuses.rejected },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          {t.orders.title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t.orders.subtitle}</p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: t.orders.summaryPending, value: counts.pending, color: 'text-amber-600 dark:text-amber-400' },
          { label: t.orders.summaryActive, value: counts.active, color: 'text-blue-600 dark:text-blue-400' },
          { label: t.orders.summaryCompleted, value: counts.completed, color: 'text-emerald-600 dark:text-emerald-400' },
          { label: t.orders.summaryRejected, value: counts.rejected, color: 'text-red-600 dark:text-red-400' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className={`font-mono text-2xl font-bold mt-1 ${stat.color}`}>{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {filterTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === tab.id
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <ClipboardList className="h-9 w-9 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.orders.noOrders}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Orders List */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredOrders.map((order) => {
              const isSelected = selectedOrder?.id === order.id;
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(order.id);
                    setStaffNoteDraft(order.staff_note || '');
                  }}
                  className={`w-full text-left rounded-xl border p-4 transition-colors space-y-2 ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {order.order_number}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-50 truncate">
                        {order.customer_name}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(order.total_amount, order.currency_code)}
                      </div>
                      <div
                        className={`text-[11px] font-semibold mt-0.5 ${
                          order.status === 'pending'
                            ? 'text-amber-600 dark:text-amber-400'
                            : order.status === 'in_transit'
                              ? order.fulfillment_type === 'pickup'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-blue-600 dark:text-blue-400'
                              : order.status === 'completed'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : order.status === 'rejected'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {getOrderStatusLabel(order, order.status)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <span className="truncate">{formatDateTime(order.created_at)}</span>
                      <span>·</span>
                      {order.fulfillment_type === 'pickup' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          <Building2 className="h-3 w-3" />
                          {t.orders.fulfillmentPickup}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-400 shrink-0">
                          <Truck className="h-3 w-3" />
                          {t.orders.fulfillmentDelivery}
                        </span>
                      )}
                    </span>
                    {order.staff_unread > 0 && canChat && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 text-slate-950 px-2 py-0.5 text-[10px] font-bold shrink-0">
                        <MessageSquare className="h-3 w-3" />
                        {order.staff_unread}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Order Inspector + Live Chat */}
          {selectedOrder && (
            <div className="lg:col-span-7 space-y-4">
              {/* Sub-tabs for Details vs Live Chat */}
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                <button
                  type="button"
                  onClick={() => setDetailTab('details')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                    detailTab === 'details'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>{selectedOrder.order_number}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDetailTab('chat')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                    detailTab === 'chat'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{t.orders.chatWithCustomer}</span>
                  {selectedOrder.staff_unread > 0 && canChat && (
                    <span className="rounded-full bg-amber-500 text-slate-950 px-1.5 py-0.5 text-[10px] font-bold">
                      {selectedOrder.staff_unread}
                    </span>
                  )}
                </button>
              </div>

              {detailTab === 'chat' ? (
                canChat ? (
                  <OrderChatPanel
                    lang={lang}
                    order={selectedOrder}
                    currentUid={currentStaff.id}
                    currentName={currentStaff.full_name}
                    currentRole="staff"
                    staffUsers={staffUsers}
                  />
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t.orders.chatDisabledHint}
                  </div>
                )
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="space-y-1">
                      <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {t.orders.orderNo}: {selectedOrder.order_number} ·{' '}
                        {formatDateTime(selectedOrder.created_at)}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                        {selectedOrder.customer_name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          {selectedOrder.fulfillment_type === 'pickup' ? (
                            <>
                              <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              {t.orders.fulfillmentPickup}
                            </>
                          ) : (
                            <>
                              <Truck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              {t.orders.fulfillmentDelivery}
                            </>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          {selectedOrder.customer_phone}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          {selectedOrder.delivery_address}
                        </span>
                      </div>
                    </div>
                    <div className="text-right space-y-0.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {t.orders.totalAmount}
                      </div>
                      <div className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(selectedOrder.total_amount, selectedOrder.currency_code)}
                      </div>
                      {Number(selectedOrder.delivery_fee || 0) > 0 && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {t.orders.subtotalLabel}:{' '}
                          {formatMoney(
                            selectedOrder.subtotal_amount ??
                              Math.max(0, selectedOrder.total_amount - Number(selectedOrder.delivery_fee || 0)),
                            selectedOrder.currency_code
                          )}{' '}
                          + {t.orders.deliveryFeeLabel}:{' '}
                          {formatMoney(Number(selectedOrder.delivery_fee || 0), selectedOrder.currency_code)}
                        </div>
                      )}
                      {selectedOrder.fulfillment_type !== 'pickup' && (
                        <div className="text-[10px] text-amber-700 dark:text-amber-300 max-w-xs ml-auto">
                          {t.orders.deliveryFeeNote}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">{t.orders.paymentMethodLabel}:</span>{' '}
                        {SELCOM_PAYMENT_LABEL}
                        {selectedOrder.payment_reference ? (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {' '}
                            · {t.orders.paymentRefLabel}: {selectedOrder.payment_reference}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {selectedOrder.delivery_notes && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs">
                      <div className="font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                        {t.orders.deliveryNotes}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {selectedOrder.delivery_notes}
                      </div>
                    </div>
                  )}

                  {/* Interactive Google Maps Drop-off Pin + Directions for Delivery Rider */}
                  {selectedOrder.fulfillment_type !== 'pickup' && (
                    selectedOrder.delivery_lat != null && selectedOrder.delivery_lng != null ? (
                      <DeliveryMapPreview
                        lang={lang}
                        lat={selectedOrder.delivery_lat}
                        lng={selectedOrder.delivery_lng}
                        address={selectedOrder.delivery_address}
                        customerName={selectedOrder.customer_name}
                      />
                    ) : (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {t.orders.mapNoPinHint}
                        </div>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            selectedOrder.delivery_address
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 transition-colors shrink-0"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          <span>{t.orders.mapSearchAddress}</span>
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                      </div>
                    )
                  )}

                  {/* Items List */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t.orders.itemsList}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {selectedOrder.items.map((it, idx) => (
                        <div
                          key={`${selectedOrder.id}-${idx}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {lang === 'sw' ? it.name_sw : it.name_en}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {it.sku} · {formatQuantity(it.quantity)} {it.unit} ×{' '}
                              {formatMoney(it.unit_price, selectedOrder.currency_code)}
                            </div>
                          </div>
                          <div className="font-mono font-semibold shrink-0">
                            {formatMoney(it.line_total, selectedOrder.currency_code)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {selectedOrder.rejection_reason && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                      <strong>{t.customerPortal.rejectionReasonLabel}:</strong>{' '}
                      {selectedOrder.rejection_reason}
                    </div>
                  )}

                  {selectedOrder.handled_by_name && (
                    <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{t.orders.handledBy}:</span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                        <span>{selectedOrder.handled_by_name}</span>
                        <StaffVerifiedBadge
                          role={
                            staffUsers.find((s) => s.id === selectedOrder.handled_by_uid)?.role ??
                            (selectedOrder.handled_by_uid === currentStaff.id
                              ? currentStaff.role
                              : 'cashier')
                          }
                          size="xs"
                        />
                      </span>
                    </div>
                  )}

                  {/* Status Controls */}
                  {canManage && selectedOrder.status !== 'completed' && selectedOrder.status !== 'rejected' && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t.orders.staffNoteLabel}
                        </label>
                        <input
                          type="text"
                          value={staffNoteDraft}
                          onChange={(e) => setStaffNoteDraft(e.target.value)}
                          placeholder={t.orders.staffNotePlaceholder}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {selectedOrder.status === 'pending' && (
                          <button
                            type="button"
                            disabled={updatingId === selectedOrder.id}
                            onClick={() =>
                              handleStatusChange(selectedOrder, 'processing', {
                                staffNote: staffNoteDraft.trim() || selectedOrder.staff_note,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span>{t.orders.actionProcess}</span>
                          </button>
                        )}

                        {(selectedOrder.status === 'pending' || selectedOrder.status === 'processing') && (
                          <button
                            type="button"
                            disabled={updatingId === selectedOrder.id}
                            onClick={() =>
                              handleStatusChange(selectedOrder, 'in_transit', {
                                staffNote: staffNoteDraft.trim() || selectedOrder.staff_note,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            {selectedOrder.fulfillment_type === 'pickup' ? (
                              <Building2 className="h-3.5 w-3.5" />
                            ) : (
                              <Truck className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {selectedOrder.fulfillment_type === 'pickup'
                                ? t.orders.actionReadyPickup
                                : t.orders.actionTransit}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={updatingId === selectedOrder.id}
                          onClick={() =>
                            handleStatusChange(selectedOrder, 'completed', {
                              staffNote: staffNoteDraft.trim() || selectedOrder.staff_note,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{t.orders.actionComplete}</span>
                        </button>

                        <button
                          type="button"
                          disabled={updatingId === selectedOrder.id}
                          onClick={() => {
                            setRejectTarget(selectedOrder);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-900 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{t.orders.actionReject}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Reject Order Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                {t.orders.rejectModalTitle} ·{' '}
                <span className="font-mono">{rejectTarget.order_number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.orders.rejectReasonLabel}
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t.orders.rejectReasonPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={updatingId === rejectTarget.id}
                onClick={() =>
                  handleStatusChange(rejectTarget, 'rejected', {
                    rejectionReason: rejectReason.trim(),
                  })
                }
                className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
              >
                {t.orders.confirmRejectBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
