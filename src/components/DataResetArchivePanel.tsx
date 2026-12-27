import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  AlertTriangle,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { isFirebaseConfigured } from '../lib/firebase';
import { firestoreRepository } from '../services/firestoreRepository';
import { posRepository } from '../services/posRepository';
import {
  DataArchiveFull,
  DataArchiveMetadata,
  Language,
  ResetScopeKey,
  StaffUser,
} from '../types/database';
import { ALL_RESET_SCOPES, downloadArchiveCsv, downloadJsonFile } from '../utils/resetScopes';

interface DataResetArchivePanelProps {
  lang: Language;
  currentStaff: StaffUser;
  counts: Record<ResetScopeKey, number>;
  onAfterChange: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function DataResetArchivePanel({
  lang,
  currentStaff,
  counts,
  onAfterChange,
  onNotify,
}: DataResetArchivePanelProps) {
  const t = getDictionary(lang);
  const r = t.settings.reset;

  const isSuperAdmin = currentStaff.role === 'admin' && currentStaff.is_active;

  const [mode, setMode] = useState<'partial' | 'full'>('partial');
  const [selectedScopes, setSelectedScopes] = useState<ResetScopeKey[]>(['sales']);
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');

  const [archives, setArchives] = useState<DataArchiveMetadata[]>([]);
  const [loadingArchives, setLoadingArchives] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');

  const [inspectArchive, setInspectArchive] = useState<DataArchiveFull | null>(null);
  const [loadingArchiveId, setLoadingArchiveId] = useState<string | null>(null);

  const [archiveSearch, setArchiveSearch] = useState('');
  const [backingUp, setBackingUp] = useState(false);

  const [restoreTarget, setRestoreTarget] = useState<DataArchiveMetadata | null>(null);
  const [restoreScopes, setRestoreScopes] = useState<ResetScopeKey[]>([]);
  const [restoring, setRestoring] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DataArchiveMetadata | null>(null);
  const [deletingArchive, setDeletingArchive] = useState(false);

  const availableScopes = useMemo(
    () =>
      isFirebaseConfigured
        ? ALL_RESET_SCOPES
        : ALL_RESET_SCOPES.filter((s) => s !== 'orders' && s !== 'member_sms'),
    []
  );

  const activeScopes = mode === 'full' ? availableScopes : selectedScopes;

  const selectedTotalRecords = useMemo(
    () => activeScopes.reduce((sum, key) => sum + (counts[key] || 0), 0),
    [activeScopes, counts]
  );

  const filteredArchives = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    if (!q) return archives;
    return archives.filter((arch) => {
      const typeWord =
        arch.reset_type === 'backup'
          ? r.typeBackup
          : arch.reset_type === 'full'
            ? r.typeFull
            : r.typePartial;
      return (
        arch.label.toLowerCase().includes(q) ||
        arch.created_by_name.toLowerCase().includes(q) ||
        (arch.notes || '').toLowerCase().includes(q) ||
        typeWord.toLowerCase().includes(q)
      );
    });
  }, [archives, archiveSearch, r.typeBackup, r.typeFull, r.typePartial]);

  const fetchArchives = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoadingArchives(true);
    try {
      const list = isFirebaseConfigured
        ? await firestoreRepository.listDataArchives()
        : await posRepository.listDataArchives(lang);
      setArchives(list);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setLoadingArchives(false);
    }
  }, [isSuperAdmin, lang, onNotify, t.common.errorGeneric]);

  useEffect(() => {
    fetchArchives();
  }, [fetchArchives]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-6 text-sm text-amber-800 dark:text-amber-300">
        {r.adminOnly}
      </div>
    );
  }

  const toggleScope = (scope: ResetScopeKey) => {
    if (mode === 'full') {
      setMode('partial');
      setSelectedScopes(availableScopes.filter((s) => s !== scope));
      return;
    }
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const mapProgress = (step: string): string => {
    switch (step) {
      case 'collecting':
        return r.progressCollecting;
      case 'archiving':
        return r.progressArchiving;
      case 'clearing':
        return r.progressClearing;
      case 'loading':
        return r.progressLoading;
      case 'restoring':
        return r.progressRestoring;
      default:
        return '';
    }
  };

  const handleOpenConfirm = () => {
    if (activeScopes.length === 0) {
      onNotify('error', r.noScopeSelected);
      return;
    }
    setConfirmText('');
    setConfirmOpen(true);
  };

  const handleExecuteReset = async () => {
    if (confirmText.trim().toUpperCase() !== 'RESET' || activeScopes.length === 0) return;
    setProcessing(true);
    setProgressLabel(r.progressCollecting);
    try {
      if (isFirebaseConfigured) {
        await firestoreRepository.resetSystemDataWithArchive({
          actor: currentStaff,
          scopes: activeScopes,
          resetType: mode,
          label,
          notes,
          onProgress: (step) => setProgressLabel(mapProgress(step)),
        });
      } else {
        setProgressLabel(r.progressArchiving);
        await posRepository.resetSystemDataWithArchive(
          {
            scopes: activeScopes,
            resetType: mode,
            label,
            notes,
          },
          lang
        );
      }

      setConfirmOpen(false);
      setConfirmText('');
      setLabel('');
      setNotes('');
      onNotify('success', r.resetSuccess);
      await fetchArchives();
      await onAfterChange();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setProcessing(false);
      setProgressLabel('');
    }
  };

  const handleInspect = async (arch: DataArchiveMetadata) => {
    setLoadingArchiveId(arch.id);
    try {
      const full = isFirebaseConfigured
        ? await firestoreRepository.loadDataArchive(arch.id)
        : await posRepository.loadDataArchive(arch.id, lang);
      setInspectArchive(full);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setLoadingArchiveId(null);
    }
  };

  const handleDownload = async (arch: DataArchiveMetadata) => {
    setLoadingArchiveId(arch.id);
    try {
      const full = isFirebaseConfigured
        ? await firestoreRepository.loadDataArchive(arch.id)
        : await posRepository.loadDataArchive(arch.id, lang);
      downloadJsonFile(`archive_${arch.created_at.slice(0, 10)}_${arch.label}`, full);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setLoadingArchiveId(null);
    }
  };

  const handleDownloadCsv = async (arch: DataArchiveMetadata) => {
    setLoadingArchiveId(arch.id);
    try {
      const full = isFirebaseConfigured
        ? await firestoreRepository.loadDataArchive(arch.id)
        : await posRepository.loadDataArchive(arch.id, lang);
      downloadArchiveCsv(full);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setLoadingArchiveId(null);
    }
  };

  const handleBackupOnly = async () => {
    if (activeScopes.length === 0) {
      onNotify('error', r.noScopeSelected);
      return;
    }
    setBackingUp(true);
    try {
      if (isFirebaseConfigured) {
        await firestoreRepository.backupDataArchiveOnly({
          actor: currentStaff,
          scopes: activeScopes,
          label,
          notes,
        });
      } else {
        await posRepository.backupDataArchiveOnly(
          {
            scopes: activeScopes,
            label,
            notes,
          },
          lang
        );
      }
      setLabel('');
      setNotes('');
      onNotify('success', r.backupSuccess);
      await fetchArchives();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setBackingUp(false);
    }
  };

  const handleConfirmDeleteArchive = async () => {
    if (!deleteTarget) return;
    setDeletingArchive(true);
    try {
      if (isFirebaseConfigured) {
        await firestoreRepository.deleteDataArchive(deleteTarget.id, currentStaff);
      } else {
        await posRepository.deleteDataArchive(deleteTarget.id, lang);
      }
      setDeleteTarget(null);
      onNotify('success', r.deleteArchiveSuccess);
      await fetchArchives();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setDeletingArchive(false);
    }
  };

  const handleOpenRestore = (arch: DataArchiveMetadata) => {
    setRestoreTarget(arch);
    setRestoreScopes(arch.scopes.filter((s) => availableScopes.includes(s)));
  };

  const handleExecuteRestore = async () => {
    if (!restoreTarget || restoreScopes.length === 0) return;
    setRestoring(true);
    setProgressLabel(r.progressLoading);
    try {
      const restoredCount = isFirebaseConfigured
        ? await firestoreRepository.restoreDataArchive({
            actor: currentStaff,
            archiveId: restoreTarget.id,
            scopes: restoreScopes,
            onProgress: (step) => setProgressLabel(mapProgress(step)),
          })
        : await posRepository.restoreDataArchive(
            { archiveId: restoreTarget.id, scopes: restoreScopes },
            lang
          );
      setRestoreTarget(null);
      setRestoreScopes([]);
      onNotify('success', `${r.restoreSuccess} (${restoredCount})`);
      await onAfterChange();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setRestoring(false);
      setProgressLabel('');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Reset Builder Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {r.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
              {r.subtitle}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 shrink-0 self-start">
            <button
              type="button"
              onClick={() => setMode('partial')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'partial'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {r.modePartial}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('full');
                setSelectedScopes([...availableScopes]);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'full'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-red-600 dark:hover:text-red-400'
              }`}
            >
              {r.modeFull}
            </button>
          </div>
        </div>

        {/* Archive Protection Notice */}
        <div className="flex items-start gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">{r.safeNoticeTitle}</div>
            <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-300/90">
              {r.safeNoticeDesc}
            </p>
          </div>
        </div>

        {/* Scope Selection Controls */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            {r.selectedSummary}:{' '}
            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
              {activeScopes.length}
            </span>{' '}
            ({selectedTotalRecords} {r.recordsUnit})
          </div>
          {mode === 'partial' && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedScopes([...availableScopes])}
                className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
              >
                {r.selectAll}
              </button>
              <button
                type="button"
                onClick={() => setSelectedScopes([])}
                className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
              >
                {r.clearSelection}
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {availableScopes.map((scope) => {
            const checked = activeScopes.includes(scope);
            const info = r.scopes[scope];
            const count = counts[scope] || 0;
            return (
              <button
                key={scope}
                type="button"
                onClick={() => toggleScope(scope)}
                className={`text-left rounded-lg border p-3.5 transition-colors flex items-start gap-3 ${
                  checked
                    ? 'border-red-300 dark:border-red-800 bg-red-50/50 dark:bg-red-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {checked ? (
                  <CheckSquare className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                ) : (
                  <Square className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {info.label}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                      {count} {r.recordsUnit}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {info.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Optional Archive Label & Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {r.archiveLabel}
            </label>
            <input
              type="text"
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={r.archiveLabelPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {r.archiveNotes}
            </label>
            <input
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={r.archiveNotesPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={activeScopes.length === 0 || backingUp || processing}
            onClick={handleBackupOnly}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 disabled:opacity-50 transition-colors"
          >
            {backingUp ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>{r.backupBtn}</span>
          </button>

          <button
            type="button"
            disabled={activeScopes.length === 0 || processing || backingUp}
            onClick={handleOpenConfirm}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
          >
            <Archive className="h-4 w-4" />
            <span>{r.resetBtn}</span>
          </button>
        </div>
      </section>

      {/* Saved Archives History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {r.archivesTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {r.archivesSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder={r.searchArchivesPlaceholder}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs w-52 sm:w-64 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
              />
            </div>
            <button
              type="button"
              onClick={fetchArchives}
              disabled={loadingArchives}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingArchives ? 'animate-spin' : ''}`} />
              <span>{r.refreshBtn}</span>
            </button>
          </div>
        </div>

        {loadingArchives && archives.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t.common.loading}</span>
          </div>
        ) : archives.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {r.emptyArchives}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{r.colDate}</th>
                  <th className="py-3 px-4">{r.colLabel}</th>
                  <th className="py-3 px-4">{r.colType}</th>
                  <th className="py-3 px-4">{r.colBy}</th>
                  <th className="py-3 px-4 text-right">{r.colRecords}</th>
                  <th className="py-3 px-4 text-right">{r.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredArchives.map((arch) => {
                  const busy = loadingArchiveId === arch.id;
                  const typeLabel =
                    arch.reset_type === 'backup'
                      ? r.typeBackup
                      : arch.reset_type === 'full'
                        ? r.typeFull
                        : r.typePartial;
                  return (
                    <tr key={arch.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(arch.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {arch.label}
                        </div>
                        {arch.notes && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {arch.notes}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          {arch.scopes.map((s) => r.scopes[s]?.label || s).join(' · ')}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                            arch.reset_type === 'backup'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : arch.reset_type === 'full'
                                ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {typeLabel}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {arch.created_by_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {arch.total_records}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleInspect(arch)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{r.viewBtn}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownload(arch)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{r.downloadBtn}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || arch.total_records === 0}
                            onClick={() => handleDownloadCsv(arch)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            <span>{r.downloadCsvBtn}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || arch.total_records === 0}
                            onClick={() => handleOpenRestore(arch)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{r.restoreBtn}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(arch)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/70 px-2 py-1.5 font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                            title={r.deleteArchiveBtn}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Confirm Archive & Reset Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {r.confirmTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {r.confirmDesc}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={processing}
                onClick={() => setConfirmOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1 text-xs">
              {activeScopes.map((s) => (
                <div key={s} className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">
                    {r.scopes[s].label}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {counts[s] || 0}
                  </span>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {r.confirmTypeHint}
              </label>
              <input
                type="text"
                autoFocus
                disabled={processing}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="RESET"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase tracking-wider"
              />
            </div>

            {processing && progressLabel && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{progressLabel}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={processing}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={processing || confirmText.trim().toUpperCase() !== 'RESET'}
                onClick={handleExecuteReset}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {processing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{r.confirmBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Archive Modal */}
      {inspectArchive && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {r.inspectTitle}: {inspectArchive.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {new Date(inspectArchive.created_at).toLocaleString()} ·{' '}
                  {inspectArchive.created_by_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectArchive(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {inspectArchive.total_records === 0 ? (
                <p className="text-slate-500">{r.inspectEmpty}</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {Object.entries(inspectArchive.counts).map(([col, num]) => (
                    <div
                      key={col}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3"
                    >
                      <div className="text-[11px] font-mono text-slate-500 truncate">{col}</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {num || 0}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {inspectArchive.notes && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-slate-600 dark:text-slate-300">
                  {inspectArchive.notes}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() =>
                  downloadJsonFile(
                    `archive_${inspectArchive.created_at.slice(0, 10)}_${inspectArchive.label}`,
                    inspectArchive
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{r.downloadBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectArchive(null)}
                className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Archive Modal */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {r.restoreTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {r.restoreDesc}
                </p>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {restoreTarget.scopes
                .filter((s) => availableScopes.includes(s))
                .map((scope) => {
                  const checked = restoreScopes.includes(scope);
                  return (
                    <button
                      key={scope}
                      type="button"
                      disabled={restoring}
                      onClick={() =>
                        setRestoreScopes((prev) =>
                          prev.includes(scope)
                            ? prev.filter((x) => x !== scope)
                            : [...prev, scope]
                        )
                      }
                      className={`w-full text-left rounded-lg border px-3 py-2.5 text-xs flex items-center gap-2.5 ${
                        checked
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {r.scopes[scope]?.label || scope}
                      </span>
                    </button>
                  );
                })}
            </div>

            {restoring && progressLabel && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{progressLabel}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={restoring || restoreScopes.length === 0}
                onClick={handleExecuteRestore}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {restoring && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{r.restoreConfirmBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Archive Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {r.deleteArchiveTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {r.deleteArchiveDesc}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingArchive}
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {deleteTarget.label} ({deleteTarget.total_records} {r.recordsUnit})
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingArchive}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={deletingArchive}
                onClick={handleConfirmDeleteArchive}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deletingArchive && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{r.deleteArchiveConfirm}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
