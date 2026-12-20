import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { firestoreRepository } from '../services/firestoreRepository';
import { CustomerOrder, Language, OrderMessage, StaffUser } from '../types/database';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

interface OrderChatPanelProps {
  lang: Language;
  order: CustomerOrder;
  currentUid: string;
  currentName: string;
  currentRole: 'customer' | 'staff';
  staffUsers?: StaffUser[];
  onClose?: () => void;
  compact?: boolean;
}

export function OrderChatPanel({
  lang,
  order,
  currentUid,
  currentName,
  currentRole,
  staffUsers = [],
  onClose,
  compact = false,
}: OrderChatPanelProps) {
  const t = getDictionary(lang);
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setError(null);
    const unsub = firestoreRepository.subscribeOrderMessages(
      order.id,
      (list) => {
        setMessages(list);
      },
      (err) => {
        setError(err instanceof Error ? err.message : t.common.errorGeneric);
      }
    );

    firestoreRepository.markOrderChatRead(order.id, currentRole).catch(() => undefined);
    return () => unsub();
  }, [order.id, currentRole, t.common.errorGeneric]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const unread = currentRole === 'customer' ? order.customer_unread : order.staff_unread;
    if (unread > 0) {
      firestoreRepository.markOrderChatRead(order.id, currentRole).catch(() => undefined);
    }
  }, [order.id, order.customer_unread, order.staff_unread, currentRole]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    try {
      await firestoreRepository.sendOrderMessage(
        order.id,
        currentUid,
        currentName,
        currentRole,
        text
      );
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSending(false);
    }
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div
      className={`flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${
        compact ? 'h-[380px]' : 'h-[460px]'
      }`}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {t.chat.title} · <span className="font-mono">{order.order_number}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {currentRole === 'staff' ? order.customer_name : t.chat.roleStaff}
            </div>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            aria-label={t.common.close}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
        {messages.length === 0 && (
          <div className="h-full flex items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-6">
            {t.chat.empty}
          </div>
        )}
        {messages.map((msg) => {
          const isMine = msg.sender_uid === currentUid;
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 mb-1 px-1">
                <span>{msg.sender_name}</span>
                {msg.sender_role === 'staff' && (
                  <StaffVerifiedBadge
                    role={staffUsers.find((s) => s.id === msg.sender_uid)?.role ?? 'cashier'}
                    size="xs"
                  />
                )}
                <span>
                  · {msg.sender_role === 'staff' ? t.chat.roleStaff : t.chat.roleCustomer}
                  {msg.created_at ? ` · ${formatTime(msg.created_at)}` : ''}
                </span>
              </div>
              <div
                className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                  isMine
                    ? 'bg-emerald-600 text-white rounded-br-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
                }`}
              >
                {msg.text}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="px-4 py-1.5 text-[11px] bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-t border-red-200 dark:border-red-900 shrink-0">
          {error}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t.chat.placeholder}
          maxLength={1000}
          className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition-colors shrink-0"
        >
          <Send className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t.chat.sendBtn}</span>
        </button>
      </form>
    </div>
  );
}
