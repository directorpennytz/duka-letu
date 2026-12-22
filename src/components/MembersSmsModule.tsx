import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Loader2,
  MessageSquare,
  Mic,
  Pause,
  Play,
  Search,
  Send,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { getRoleLabel, ROLE_ORDER } from '../auth/permissions';
import { getDictionary } from '../i18n/translations';
import { isFirebaseConfigured } from '../lib/firebase';
import { firestoreRepository } from '../services/firestoreRepository';
import {
  Language,
  MemberSmsMessage,
  MemberSmsThread,
  OnlinePresenceEntry,
  StaffDirectoryMember,
  StaffRole,
  StaffUser,
  ToastMessage,
} from '../types/database';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';
import { getSafeAvatarUrl, isSafeAudioDataUrl } from '../utils/security';

interface MembersSmsModuleProps {
  lang: Language;
  currentStaff: StaffUser;
  staffUsers: StaffUser[];
  directoryMembers: StaffDirectoryMember[];
  threads: MemberSmsThread[];
  onlineUsers: OnlinePresenceEntry[];
  onNotify: (type: ToastMessage['type'], message: string) => void;
}

const MAX_VOICE_DURATION_SEC = 45;

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function formatMessageTime(iso: string, lang: Language): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  }
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('READ_ERROR'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(blob);
  });
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

interface MemberAvatarProps {
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  online?: boolean;
}

const MemberAvatar: React.FC<MemberAvatarProps> = ({
  name,
  avatarUrl,
  size = 'md',
  online = false,
}) => {
  const sizeClass =
    size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-10 w-10 text-xs';
  const dotClass =
    size === 'sm' ? 'h-2 w-2 border' : 'h-2.5 w-2.5 border-2';

  const safeAvatar = getSafeAvatarUrl(avatarUrl);
  return (
    <div className="relative shrink-0">
      {safeAvatar ? (
        <img
          src={safeAvatar}
          alt={name}
          className={`${sizeClass} rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800`}
        />
      ) : (
        <div
          className={`${sizeClass} rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center font-bold select-none`}
        >
          {getInitials(name)}
        </div>
      )}
      {online && (
        <span
          className={`absolute bottom-0 right-0 ${dotClass} rounded-full bg-emerald-500 border-white dark:border-slate-900`}
          aria-hidden="true"
        />
      )}
    </div>
  );
};

interface VoiceNotePlayerProps {
  src: string;
  durationSec: number;
  isOwn: boolean;
  playLabel: string;
  pauseLabel: string;
  voiceLabel: string;
}

const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({
  src,
  durationSec,
  isOwn,
  playLabel,
  pauseLabel,
  voiceLabel,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(durationSec || 1);

  useEffect(() => {
    setTotalSec(durationSec || 1);
  }, [durationSec]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const progress = totalSec > 0 ? Math.min(100, (currentSec / totalSec) * 100) : 0;

  const safeSrc = isSafeAudioDataUrl(src) ? src : '';
  return (
    <div className="flex items-center gap-2.5 min-w-[190px] sm:min-w-[220px]">
      {safeSrc ? (
        <audio
          ref={audioRef}
          src={safeSrc}
          preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setTotalSec(Math.round(d));
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentSec(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
          setCurrentSec(0);
        }}
        />
      ) : null}

      <button
        type="button"
        onClick={togglePlay}
        className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white text-emerald-700 hover:bg-emerald-50'
            : 'bg-emerald-600 text-white hover:bg-emerald-700'
        }`}
        aria-label={playing ? pauseLabel : playLabel}
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          className={`h-1.5 w-full rounded-full overflow-hidden ${
            isOwn ? 'bg-white/30' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <div
            className={`h-full rounded-full transition-all ${
              isOwn ? 'bg-white' : 'bg-emerald-600 dark:bg-emerald-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div
          className={`flex items-center justify-between text-[10px] font-medium tabular-nums ${
            isOwn ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <Mic className="h-2.5 w-2.5" />
            {voiceLabel}
          </span>
          <span>{playing ? formatDuration(currentSec) : formatDuration(totalSec)}</span>
        </div>
      </div>
    </div>
  );
};

export const MembersSmsModule: React.FC<MembersSmsModuleProps> = ({
  lang,
  currentStaff,
  staffUsers,
  directoryMembers,
  threads,
  onlineUsers,
  onNotify,
}) => {
  const t = getDictionary(lang);
  const m = t.membersSms;

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MemberSmsMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Text SMS composer state
  const [smsText, setSmsText] = useState('');
  const [sending, setSending] = useState(false);

  // Voice Note recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const cancelRecordingFlagRef = useRef<boolean>(false);

  // Local non-Firebase fallback store (only used if Firebase isn't configured)
  const [localFallbackMessages, setLocalFallbackMessages] = useState<
    Record<string, MemberSmsMessage[]>
  >({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const onlineUserIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const entry of onlineUsers) {
      if (entry.userId) set.add(entry.userId);
    }
    return set;
  }, [onlineUsers]);

  // Merge PII-free directory with any locally known staffUsers (excluding self & unauthenticated invites)
  const allOtherMembers = useMemo(() => {
    const byId = new Map<string, StaffDirectoryMember>();

    for (const s of staffUsers) {
      if (!s.auth_user_id || s.id === currentStaff.id || s.is_active === false) continue;
      byId.set(s.id, {
        id: s.id,
        full_name: s.full_name,
        role: s.role,
        avatar_url: s.avatar_url || '',
        is_active: s.is_active,
      });
    }

    for (const d of directoryMembers) {
      if (!d.id || d.id === currentStaff.id || d.is_active === false) continue;
      byId.set(d.id, d);
    }

    return Array.from(byId.values());
  }, [directoryMembers, staffUsers, currentStaff.id]);

  // Map thread by counterpart UID
  const threadByCounterpartUid = useMemo(() => {
    const map = new Map<string, MemberSmsThread>();
    for (const th of threads) {
      const otherUid =
        th.uid_low === currentStaff.id
          ? th.uid_high
          : th.uid_high === currentStaff.id
            ? th.uid_low
            : '';
      if (otherUid) {
        map.set(otherUid, th);
      }
    }
    return map;
  }, [threads, currentStaff.id]);

  const getUnreadForThread = (th: MemberSmsThread | undefined): number => {
    if (!th) return 0;
    return th.uid_low === currentStaff.id ? th.unread_low : th.unread_high;
  };

  // Filtered and smartly ordered staff roster
  const visibleMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allOtherMembers
      .filter((member) => {
        if (roleFilter !== 'all' && member.role !== roleFilter) return false;
        if (!q) return true;
        const titleEn = getRoleLabel(member.role, 'en').toLowerCase();
        const titleSw = getRoleLabel(member.role, 'sw').toLowerCase();
        return (
          member.full_name.toLowerCase().includes(q) ||
          titleEn.includes(q) ||
          titleSw.includes(q)
        );
      })
      .sort((a, b) => {
        const thA = threadByCounterpartUid.get(a.id);
        const thB = threadByCounterpartUid.get(b.id);
        const unreadA = getUnreadForThread(thA);
        const unreadB = getUnreadForThread(thB);
        if (unreadA !== unreadB) return unreadB - unreadA;
        const timeA = thA?.last_message_at || '';
        const timeB = thB?.last_message_at || '';
        if (timeA !== timeB) return timeB.localeCompare(timeA);
        const onlineA = onlineUserIdSet.has(a.id) ? 1 : 0;
        const onlineB = onlineUserIdSet.has(b.id) ? 1 : 0;
        if (onlineA !== onlineB) return onlineB - onlineA;
        return a.full_name.localeCompare(b.full_name);
      });
  }, [allOtherMembers, searchTerm, roleFilter, threadByCounterpartUid, onlineUserIdSet, currentStaff.id]);

  const selectedMember = useMemo(
    () => allOtherMembers.find((member) => member.id === selectedMemberId) ?? null,
    [allOtherMembers, selectedMemberId]
  );

  const activeThreadId = selectedMember
    ? firestoreRepository.makeMemberThreadId(currentStaff.id, selectedMember.id)
    : null;

  const activeThread = selectedMember
    ? threadByCounterpartUid.get(selectedMember.id) ?? null
    : null;

  // Live subscription to active 1-to-1 messages
  useEffect(() => {
    if (!selectedMember || !activeThreadId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    if (!isFirebaseConfigured) {
      setMessages(localFallbackMessages[activeThreadId] ?? []);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    const unsub = firestoreRepository.subscribeMemberSmsMessages(
      activeThreadId,
      currentStaff.id,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      }
    );
    return () => unsub();
  }, [selectedMember?.id, activeThreadId, currentStaff.id, localFallbackMessages]);

  // Clear unread counter when opening or receiving messages in active conversation
  useEffect(() => {
    if (!isFirebaseConfigured || !activeThread) return;
    const unread =
      activeThread.uid_low === currentStaff.id
        ? activeThread.unread_low
        : activeThread.unread_high;
    if (unread > 0) {
      firestoreRepository.markMemberThreadRead(activeThread, currentStaff.id).catch(() => undefined);
    }
  }, [activeThread, currentStaff.id]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedMemberId]);

  const cleanupRecordingResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
  };

  // Stop active recording cleanly when leaving component or switching member
  useEffect(() => {
    return () => {
      cancelRecordingFlagRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingResources();
    };
  }, [selectedMemberId]);

  const handleSendTextSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !smsText.trim() || sending) return;
    const textToSend = smsText.trim();
    setSmsText('');
    setSending(true);
    try {
      if (isFirebaseConfigured) {
        await firestoreRepository.sendMemberTextSms(currentStaff, selectedMember.id, textToSend);
      } else if (activeThreadId) {
        const [uidLow, uidHigh] = [currentStaff.id, selectedMember.id].sort();
        const fallbackMsg: MemberSmsMessage = {
          id: `msms-${Date.now()}`,
          thread_id: activeThreadId,
          participants: [uidLow, uidHigh],
          sender_uid: currentStaff.id,
          sender_name: currentStaff.full_name,
          sender_role: currentStaff.role,
          sender_avatar_url: currentStaff.avatar_url || '',
          recipient_uid: selectedMember.id,
          message_type: 'text',
          text: textToSend,
          voice_data_url: '',
          voice_duration_sec: 0,
          created_at: new Date().toISOString(),
        };
        setLocalFallbackMessages((prev) => ({
          ...prev,
          [activeThreadId]: [...(prev[activeThreadId] ?? []), fallbackMsg],
        }));
      }
    } catch (err) {
      setSmsText(textToSend);
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSending(false);
    }
  };

  const handleStartRecording = async () => {
    if (!selectedMember || isRecording || sending) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onNotify('error', m.voiceUnsupportedError);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onNotify('error', m.micDeniedError);
      return;
    }

    const recipientSnapshot = selectedMember;
    const threadSnapshotId = activeThreadId;
    const mimeType = pickAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24000 })
        : new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    cancelRecordingFlagRef.current = false;
    mediaStreamRef.current = stream;
    mediaRecorderRef.current = recorder;
    audioChunksRef.current = [];
    recordStartMsRef.current = Date.now();
    setRecordingSec(0);
    setIsRecording(true);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        audioChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      const wasCancelled = cancelRecordingFlagRef.current;
      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - recordStartMsRef.current) / 1000)
      );
      const chunks = [...audioChunksRef.current];
      const finalMime = recorder.mimeType || mimeType || 'audio/webm';
      cleanupRecordingResources();
      setIsRecording(false);
      setRecordingSec(0);

      if (wasCancelled) return;
      if (chunks.length === 0 || elapsedSec < 1) {
        onNotify('error', m.voiceTooShortError);
        return;
      }

      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size < 200) {
        onNotify('error', m.voiceTooShortError);
        return;
      }

      setSending(true);
      try {
        const dataUrl = await blobToDataUrl(blob);
        if (!dataUrl.startsWith('data:audio/')) {
          onNotify('error', m.voiceUnsupportedError);
          return;
        }
        if (dataUrl.length > 440000) {
          onNotify('error', m.voiceTooLargeError);
          return;
        }

        if (isFirebaseConfigured) {
          await firestoreRepository.sendMemberVoiceNote(
            currentStaff,
            recipientSnapshot.id,
            dataUrl,
            elapsedSec,
            m.voicePreviewPrefix
          );
        } else if (threadSnapshotId) {
          const [uidLow, uidHigh] = [currentStaff.id, recipientSnapshot.id].sort();
          const fallbackMsg: MemberSmsMessage = {
            id: `msms-${Date.now()}`,
            thread_id: threadSnapshotId,
            participants: [uidLow, uidHigh],
            sender_uid: currentStaff.id,
            sender_name: currentStaff.full_name,
            sender_role: currentStaff.role,
            sender_avatar_url: currentStaff.avatar_url || '',
            recipient_uid: recipientSnapshot.id,
            message_type: 'voice',
            text: '',
            voice_data_url: dataUrl,
            voice_duration_sec: elapsedSec,
            created_at: new Date().toISOString(),
          };
          setLocalFallbackMessages((prev) => ({
            ...prev,
            [threadSnapshotId]: [...(prev[threadSnapshotId] ?? []), fallbackMsg],
          }));
        }
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
      } finally {
        setSending(false);
      }
    };

    recorder.start(250);
    recordTimerRef.current = window.setInterval(() => {
      const secs = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
      setRecordingSec(secs);
      if (secs >= MAX_VOICE_DURATION_SEC && recorder.state !== 'inactive') {
        recorder.stop();
      }
    }, 250);
  };

  const handleStopAndSendVoice = () => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
    cancelRecordingFlagRef.current = false;
    mediaRecorderRef.current.stop();
  };

  const handleCancelRecording = () => {
    cancelRecordingFlagRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
      setIsRecording(false);
      setRecordingSec(0);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          {m.title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{m.subtitle}</p>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-[560px]">
        {/* Left Pane: Staff Operators Directory */}
        <section
          className={`lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-xs h-[620px] ${
            selectedMember ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {m.directoryTitle}
              </span>
              <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {allOtherMembers.length}
              </span>
            </div>

            {/* Search by Name or Role */}
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={m.searchPlaceholder}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>

            {/* Filter by Role / Title */}
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRole)}
              aria-label={m.allRoles}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            >
              <option value="all">{m.allRoles}</option>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r, lang)}
                </option>
              ))}
            </select>
          </div>

          {/* Staff Member List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {visibleMembers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {m.noMembers}
              </div>
            ) : (
              visibleMembers.map((member) => {
                const thread = threadByCounterpartUid.get(member.id);
                const unread = getUnreadForThread(thread);
                const isSelected = selectedMemberId === member.id;
                const isOnline = onlineUserIdSet.has(member.id);
                const roleLabel = getRoleLabel(member.role, lang);

                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedMemberId(member.id)}
                    className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <MemberAvatar
                      name={member.full_name}
                      avatarUrl={member.avatar_url}
                      size="md"
                      online={isOnline}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {member.full_name}
                          </span>
                          <StaffVerifiedBadge role={member.role} size="xs" />
                        </div>
                        {thread?.last_message_at && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                            {formatMessageTime(thread.last_message_at, lang)}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 truncate">
                          {roleLabel}
                        </span>
                        {unread > 0 && (
                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold tabular-nums shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>

                      {thread?.last_message_preview && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {thread.last_sender_uid === currentStaff.id ? `${m.youTag}: ` : ''}
                          {thread.last_message_preview}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Pane: Conversation Window (Text SMS + Voice Notes Only) */}
        <section
          className={`lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-xs h-[620px] ${
            selectedMember ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedMember ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="h-14 w-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
                <MessageSquare className="h-7 w-7" />
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {m.selectMemberPrompt}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1.5">
                {m.selectMemberHint}
              </p>
              <div className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>{m.onlyAllowedNotice}</span>
              </div>
            </div>
          ) : (
            <>
              {/* Recipient Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedMemberId(null)}
                    className="lg:hidden rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    aria-label={m.backToMembers}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <MemberAvatar
                    name={selectedMember.full_name}
                    avatarUrl={selectedMember.avatar_url}
                    size="lg"
                    online={onlineUserIdSet.has(selectedMember.id)}
                  />

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50 truncate">
                        {selectedMember.full_name}
                      </h2>
                      <StaffVerifiedBadge role={selectedMember.role} size="sm" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {getRoleLabel(selectedMember.role, lang)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        •
                      </span>
                      <span
                        className={
                          onlineUserIdSet.has(selectedMember.id)
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {onlineUserIdSet.has(selectedMember.id) ? m.onlineBadge : m.offlineBadge}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                  <Mic className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{m.onlyAllowedNotice}</span>
                </div>
              </div>

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40 dark:bg-slate-950/30">
                {loadingMessages ? (
                  <div className="h-full flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4">
                    <MemberAvatar
                      name={selectedMember.full_name}
                      avatarUrl={selectedMember.avatar_url}
                      size="lg"
                      online={onlineUserIdSet.has(selectedMember.id)}
                    />
                    <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
                      {m.emptyThread.replace('{name}', selectedMember.full_name)}
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isOwn = msg.sender_uid === currentStaff.id;
                    const senderAvatar = isOwn
                      ? currentStaff.avatar_url || msg.sender_avatar_url
                      : selectedMember.avatar_url || msg.sender_avatar_url;
                    const senderName = isOwn ? currentStaff.full_name : selectedMember.full_name;
                    const senderRole = isOwn ? currentStaff.role : selectedMember.role;

                    return (
                      <div
                        key={msg.id}
                        className={`flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}
                      >
                        {!isOwn && (
                          <MemberAvatar name={senderName} avatarUrl={senderAvatar} size="sm" />
                        )}

                        <div
                          className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                            isOwn
                              ? 'bg-emerald-600 text-white rounded-br-sm'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {!isOwn && (
                            <div className="flex items-center gap-1 mb-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              <span className="truncate">{senderName}</span>
                              <StaffVerifiedBadge role={senderRole} size="xs" />
                              <span className="text-slate-400 dark:text-slate-500 font-normal truncate">
                                · {getRoleLabel(senderRole, lang)}
                              </span>
                            </div>
                          )}

                          {msg.message_type === 'voice' ? (
                            <VoiceNotePlayer
                              src={msg.voice_data_url}
                              durationSec={msg.voice_duration_sec}
                              isOwn={isOwn}
                              playLabel={m.playVoice}
                              pauseLabel={m.pauseVoice}
                              voiceLabel={m.voiceNoteLabel}
                            />
                          ) : (
                            <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                              {msg.text}
                            </p>
                          )}

                          <div
                            className={`mt-1 text-[10px] text-right tabular-nums ${
                              isOwn ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {formatMessageTime(msg.created_at, lang)}
                          </div>
                        </div>

                        {isOwn && (
                          <MemberAvatar name={senderName} avatarUrl={senderAvatar} size="sm" />
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Bar (Strictly Text SMS & Voice Note Only) */}
              <div className="p-3 sm:p-4 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                {isRecording ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300 truncate">
                        {m.recordingLabel}
                      </span>
                      <span className="font-mono text-xs font-bold text-red-700 dark:text-red-300 tabular-nums shrink-0">
                        {formatDuration(recordingSec)} / {formatDuration(MAX_VOICE_DURATION_SEC)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCancelRecording}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{m.cancelRecord}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStopAndSendVoice}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>{m.stopAndSend}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSendTextSms} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      disabled={sending}
                      title={m.recordVoice}
                      aria-label={m.recordVoice}
                      className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-400 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
                    >
                      <Mic className="h-4 w-4" />
                    </button>

                    <input
                      type="text"
                      maxLength={1000}
                      value={smsText}
                      onChange={(e) => setSmsText(e.target.value)}
                      placeholder={m.inputPlaceholder}
                      disabled={sending}
                      className="flex-1 min-w-0 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                    />

                    <button
                      type="submit"
                      disabled={!smsText.trim() || sending}
                      className="h-10 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 text-xs sm:text-sm font-semibold text-white transition-colors shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      <span className="hidden sm:inline">{m.sendBtn}</span>
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
