import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  User,
  AlertCircle,
} from 'lucide-react';
import { getRoleLabel } from '../auth/permissions';
import { getDictionary } from '../i18n/translations';
import { Language, StaffSex, StaffUser, ToastMessage } from '../types/database';
import { getSafeAvatarUrl } from '../utils/security';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

export interface ProfileUpdateInput {
  full_name: string;
  phone: string;
  sex: StaffSex;
  age: number | null;
  date_of_birth: string;
  avatar_url: string;
  address: string;
  bio: string;
  emergency_contact: string;
}

interface ProfileModuleProps {
  lang: Language;
  currentStaff: StaffUser;
  onSaveProfile: (input: ProfileUpdateInput) => Promise<void>;
  onNotify: (type: ToastMessage['type'], message: string) => void;
}

const MAX_AVATAR_DATA_URL_LEN = 190000;
const AVATAR_SIZE = 256;

function computeAgeFromDob(dob: string): number | null {
  if (!dob) return null;
  const parsed = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  let years = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsed.getDate())) {
    years -= 1;
  }
  if (years < 1 || years > 120) return null;
  return years;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatMemberSince(iso: string, lang: Language): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function processAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      reject(new Error('INVALID_TYPE'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('DECODE_FAILED'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = AVATAR_SIZE;
        canvas.height = AVATAR_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('CANVAS_UNAVAILABLE'));
          return;
        }

        // Fill clean white background so transparent PNGs/WebPs render crisply in JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);

        // Center-crop square from source image
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > MAX_AVATAR_DATA_URL_LEN) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.62);
        }
        if (dataUrl.length > MAX_AVATAR_DATA_URL_LEN) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileModule: React.FC<ProfileModuleProps> = ({
  lang,
  currentStaff,
  onSaveProfile,
  onNotify,
}) => {
  const t = getDictionary(lang);
  const p = t.profile;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState(currentStaff.full_name ?? '');
  const [phone, setPhone] = useState(currentStaff.phone ?? '');
  const [sex, setSex] = useState<StaffSex>(currentStaff.sex ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(currentStaff.date_of_birth ?? '');
  const [ageInput, setAgeInput] = useState(
    currentStaff.age !== null && currentStaff.age !== undefined ? String(currentStaff.age) : ''
  );
  const [avatarUrl, setAvatarUrl] = useState(currentStaff.avatar_url ?? '');
  const [address, setAddress] = useState(currentStaff.address ?? '');
  const [bio, setBio] = useState(currentStaff.bio ?? '');
  const [emergencyContact, setEmergencyContact] = useState(currentStaff.emergency_contact ?? '');

  const [saving, setSaving] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoStatus, setPhotoStatus] = useState<'ready' | 'removed' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Sync local fields when switching user or receiving authoritative profile update
  useEffect(() => {
    setFullName(currentStaff.full_name ?? '');
    setPhone(currentStaff.phone ?? '');
    setSex(currentStaff.sex ?? '');
    setDateOfBirth(currentStaff.date_of_birth ?? '');
    setAgeInput(
      currentStaff.age !== null && currentStaff.age !== undefined ? String(currentStaff.age) : ''
    );
    setAvatarUrl(currentStaff.avatar_url ?? '');
    setAddress(currentStaff.address ?? '');
    setBio(currentStaff.bio ?? '');
    setEmergencyContact(currentStaff.emergency_contact ?? '');
    setPhotoStatus(null);
    setFormError(null);
  }, [
    currentStaff.id,
    currentStaff.full_name,
    currentStaff.phone,
    currentStaff.sex,
    currentStaff.date_of_birth,
    currentStaff.age,
    currentStaff.avatar_url,
    currentStaff.address,
    currentStaff.bio,
    currentStaff.emergency_contact,
  ]);

  const isDirty = useMemo(() => {
    const savedAge =
      currentStaff.age !== null && currentStaff.age !== undefined ? String(currentStaff.age) : '';
    return (
      fullName !== (currentStaff.full_name ?? '') ||
      phone !== (currentStaff.phone ?? '') ||
      sex !== (currentStaff.sex ?? '') ||
      dateOfBirth !== (currentStaff.date_of_birth ?? '') ||
      ageInput !== savedAge ||
      avatarUrl !== (currentStaff.avatar_url ?? '') ||
      address !== (currentStaff.address ?? '') ||
      bio !== (currentStaff.bio ?? '') ||
      emergencyContact !== (currentStaff.emergency_contact ?? '')
    );
  }, [
    fullName,
    phone,
    sex,
    dateOfBirth,
    ageInput,
    avatarUrl,
    address,
    bio,
    emergencyContact,
    currentStaff,
  ]);

  const handleReset = () => {
    setFullName(currentStaff.full_name ?? '');
    setPhone(currentStaff.phone ?? '');
    setSex(currentStaff.sex ?? '');
    setDateOfBirth(currentStaff.date_of_birth ?? '');
    setAgeInput(
      currentStaff.age !== null && currentStaff.age !== undefined ? String(currentStaff.age) : ''
    );
    setAvatarUrl(currentStaff.avatar_url ?? '');
    setAddress(currentStaff.address ?? '');
    setBio(currentStaff.bio ?? '');
    setEmergencyContact(currentStaff.emergency_contact ?? '');
    setPhotoStatus(null);
    setFormError(null);
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingPhoto(true);
    setFormError(null);
    try {
      const dataUrl = await processAvatarFile(file);
      setAvatarUrl(dataUrl);
      setPhotoStatus('ready');
    } catch {
      onNotify('error', p.invalidImageError);
      setFormError(p.invalidImageError);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setAvatarUrl('');
    setPhotoStatus('removed');
  };

  const handleDobChange = (nextDob: string) => {
    setDateOfBirth(nextDob);
    const calculated = computeAgeFromDob(nextDob);
    if (calculated !== null && calculated >= 16 && calculated <= 120) {
      setAgeInput(String(calculated));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setFormError(p.nameRequired);
      return;
    }

    let parsedAge: number | null = null;
    if (ageInput.trim() !== '') {
      const n = Number(ageInput.trim());
      if (!Number.isFinite(n) || n < 16 || n > 120) {
        setFormError(p.ageRangeError);
        return;
      }
      parsedAge = Math.round(n);
    }

    setSaving(true);
    try {
      await onSaveProfile({
        full_name: trimmedName,
        phone: phone.trim(),
        sex,
        age: parsedAge,
        date_of_birth: dateOfBirth.trim(),
        avatar_url: avatarUrl,
        address: address.trim(),
        bio: bio.trim(),
        emergency_contact: emergencyContact.trim(),
      });
      setPhotoStatus(null);
      onNotify('success', p.saveSuccess);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.common.errorGeneric;
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const isAdmin = currentStaff.role === 'admin';
  const roleLabel = getRoleLabel(currentStaff.role, lang);
  const sexOptions: { value: StaffSex; label: string }[] = [
    { value: '', label: p.sexUnset },
    { value: 'male', label: p.sexMale },
    { value: 'female', label: p.sexFemale },
    { value: 'other', label: p.sexOther },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {p.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {p.subtitle}
          </p>
        </div>
        {isDirty && (
          <div className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            <span>{p.unsavedChanges}</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Profile Identity & Photo Card */}
        <section className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div
            className={`h-24 relative ${
              isAdmin
                ? 'bg-gradient-to-br from-slate-900 via-blue-950 to-emerald-900'
                : 'bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900'
            }`}
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.28),transparent_60%)]" />
          </div>

          <div className="px-6 pb-6">
            {/* Avatar Upload Area */}
            <div className="-mt-14 flex flex-col items-center text-center">
              <div className="relative group">
                <div className="h-28 w-28 rounded-full border-4 border-white dark:border-slate-900 bg-slate-100 dark:bg-slate-800 shadow-lg overflow-hidden flex items-center justify-center">
                  {processingPhoto ? (
                    <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
                  ) : getSafeAvatarUrl(avatarUrl) ? (
                    <img
                      src={getSafeAvatarUrl(avatarUrl)}
                      alt={fullName || currentStaff.full_name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl font-bold tracking-tight text-slate-600 dark:text-slate-200 select-none">
                      {getInitials(fullName || currentStaff.full_name)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={processingPhoto}
                  className="absolute bottom-0.5 right-0.5 h-9 w-9 rounded-full border-2 border-white dark:border-slate-900 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md flex items-center justify-center transition-transform active:scale-95 disabled:opacity-60"
                  title={avatarUrl ? p.changePhoto : p.uploadPhoto}
                  aria-label={avatarUrl ? p.changePhoto : p.uploadPhoto}
                >
                  <Camera className="h-4 w-4" />
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handlePhotoChange}
              />

              {/* Name + Verification Tick + Role */}
              <div className="mt-4 flex items-center justify-center gap-1.5 max-w-full">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50 truncate">
                  {fullName.trim() || currentStaff.full_name}
                </h2>
                <StaffVerifiedBadge role={currentStaff.role} size="md" />
              </div>
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400 mt-0.5">
                {roleLabel}
              </p>

              {/* Upload / Remove Actions */}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={processingPhoto}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-60"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{avatarUrl ? p.changePhoto : p.uploadPhoto}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    disabled={processingPhoto}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{p.removePhoto}</span>
                  </button>
                )}
              </div>

              <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
                {p.photoHint}
              </p>

              {photoStatus && (
                <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {photoStatus === 'ready' ? p.photoReady : p.photoRemoved}
                </p>
              )}
            </div>

            {/* Read-only Account Summary */}
            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                  <Mail className="h-3.5 w-3.5" />
                  {p.email}
                </span>
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate text-right">
                  {currentStaff.email}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {p.accountStatus}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {p.activeLabel}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                  <Calendar className="h-3.5 w-3.5" />
                  {p.memberSince}
                </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {formatMemberSince(currentStaff.created_at, lang)}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  <StaffVerifiedBadge role={currentStaff.role} size="xs" />
                  <span>{isAdmin ? p.verifiedAdmin : p.verifiedStaff}</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
                  {p.readOnlyNotice}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Editable Form Sections */}
        <div className="lg:col-span-8 space-y-6">
          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Personal Information Card */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <User className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {p.personalSection}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Full Name */}
              <div className="sm:col-span-2">
                <label
                  htmlFor="profile-full-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.fullName} <span className="text-red-500">*</span>
                </label>
                <input
                  id="profile-full-name"
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={p.fullNamePlaceholder}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                />
              </div>

              {/* Sex */}
              <div className="sm:col-span-2">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {p.sex}
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label={p.sex}>
                  {sexOptions.map((opt) => {
                    const active = sex === opt.value;
                    return (
                      <button
                        key={opt.value || 'unset'}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSex(opt.value)}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Date of Birth */}
              <div>
                <label
                  htmlFor="profile-dob"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.dateOfBirth}
                </label>
                <input
                  id="profile-dob"
                  type="date"
                  value={dateOfBirth}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={(e) => handleDobChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                />
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  {p.ageAutoHint}
                </p>
              </div>

              {/* Age */}
              <div>
                <label
                  htmlFor="profile-age"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.age}
                </label>
                <input
                  id="profile-age"
                  type="number"
                  min={16}
                  max={120}
                  step={1}
                  value={ageInput}
                  onChange={(e) => setAgeInput(e.target.value)}
                  placeholder={p.agePlaceholder}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors tabular-nums"
                />
              </div>

              {/* Short Bio */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="profile-bio"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {p.bio}
                  </label>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                    {bio.length}/300
                  </span>
                </div>
                <textarea
                  id="profile-bio"
                  rows={3}
                  maxLength={300}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={p.bioPlaceholder}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors resize-none"
                />
              </div>
            </div>
          </section>

          {/* Contact & Emergency Card */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                <Phone className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {p.contactSection}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Phone */}
              <div>
                <label
                  htmlFor="profile-phone"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.phone}
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="profile-phone"
                    type="tel"
                    maxLength={40}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={p.phonePlaceholder}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Emergency Contact */}
              <div>
                <label
                  htmlFor="profile-emergency"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.emergencyContact}
                </label>
                <input
                  id="profile-emergency"
                  type="text"
                  maxLength={120}
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder={p.emergencyPlaceholder}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                />
              </div>

              {/* Address */}
              <div className="sm:col-span-2">
                <label
                  htmlFor="profile-address"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {p.address}
                </label>
                <div className="relative">
                  <MapPin className="h-4 w-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
                  <input
                    id="profile-address"
                    type="text"
                    maxLength={240}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={p.addressPlaceholder}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={handleReset}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-45 disabled:pointer-events-none"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{p.resetBtn}</span>
            </button>

            <button
              type="submit"
              disabled={!isDirty || saving || processingPhoto}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{saving ? p.savingBtn : p.saveBtn}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
