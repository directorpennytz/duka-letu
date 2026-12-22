import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  Loader2,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

export interface DeliveryMapCoordinates {
  lat: number;
  lng: number;
  placeId?: string;
}

interface DeliveryMapPickerProps {
  lang: Language;
  value: DeliveryMapCoordinates | null;
  onSelectLocation: (
    coords: DeliveryMapCoordinates,
    suggestedAddress?: string,
    replaceAddress?: boolean
  ) => void;
}

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface PlacePredictionResult {
  placeId?: string;
  text?: { text?: string };
  toPlace: () => {
    id?: string;
    displayName?: unknown;
    formattedAddress?: unknown;
    location?: {
      lat: number | (() => number);
      lng: number | (() => number);
    } | null;
    fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
  };
}

interface AutocompleteSuggestionItem {
  placePrediction?: PlacePredictionResult | null;
}

interface AutocompleteSessionTokenInstance {
  readonly _brand?: unknown;
}

interface PlacesLibraryCompat {
  AutocompleteSessionToken: new () => AutocompleteSessionTokenInstance;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      sessionToken?: AutocompleteSessionTokenInstance;
      language?: string;
      includedRegionCodes?: string[];
    }) => Promise<{ suggestions?: AutocompleteSuggestionItem[] }>;
  };
}

interface MarkerDragEventCompat {
  latLng?: {
    lat: () => number;
    lng: () => number;
  } | null;
}

const DEFAULT_TANZANIA_CENTER: LatLngLiteral = {
  lat: -6.7924,
  lng: 39.2083,
};

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceeded') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('429')
  );
}

function formatCoordsLabel(lat: number, lng: number, lang: Language): string {
  const prefix = lang === 'sw' ? 'Eneo la Ramani' : 'Map Pin';
  return `${prefix} (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
}

function DeliveryMapPickerInner({
  lang,
  value,
  onSelectLocation,
}: DeliveryMapPickerProps) {
  const t = getDictionary(lang);
  const map = useMap('customer-delivery-picker');
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const sessionTokenRef = useRef<AutocompleteSessionTokenInstance | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const trimmedQuery = searchQuery.trim();
  const localeCode = lang === 'sw' ? 'sw' : 'en';

  // Close autocomplete dropdown when clicking outside
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [dropdownOpen]);

  // Debounced Places API (New) AutocompleteSuggestion with session tokens & primitive deps
  useEffect(() => {
    if (!placesLib) return;

    if (trimmedQuery.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setSearchError(false);
      setSearchLoading(false);
      return;
    }

    const requestKey = `${trimmedQuery}::${localeCode}::${retryTick}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } =
        placesLib as unknown as PlacesLibraryCompat;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setSearchLoading(true);
      setSearchError(false);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmedQuery,
        sessionToken: sessionTokenRef.current,
        language: localeCode,
        includedRegionCodes: ['tz'],
      })
        .then((res: { suggestions?: AutocompleteSuggestionItem[] }) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setDropdownOpen(true);
          setSearchLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setSearchLoading(false);
          setSearchError(true);
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setSearchLoading(false);
      }
    };
  }, [placesLib, trimmedQuery, localeCode, retryTick]);

  const panToPin = useCallback(
    (lat: number, lng: number, zoomLevel = 17) => {
      if (!map) return;
      map.panTo({ lat, lng });
      const currentZoom = map.getZoom() ?? 13;
      if (currentZoom < zoomLevel) {
        map.setZoom(zoomLevel);
      }
    },
    [map]
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: AutocompleteSuggestionItem) => {
      const prediction = suggestion.placePrediction;
      if (!prediction) return;

      const fallbackText = prediction.text?.text || '';
      const place = prediction.toPlace();

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'id'],
        });

        sessionTokenRef.current = null;
        lastFetchedKeyRef.current = null;
        setDropdownOpen(false);
        setSuggestions([]);

        const loc = place.location;
        if (!loc) return;

        const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
        const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const displayName = place.displayName ? String(place.displayName).trim() : '';
        const formatted = place.formattedAddress ? String(place.formattedAddress).trim() : '';
        let resolvedLabel = fallbackText;
        if (displayName && formatted) {
          resolvedLabel = formatted.toLowerCase().startsWith(displayName.toLowerCase())
            ? formatted
            : `${displayName}, ${formatted}`;
        } else if (formatted || displayName) {
          resolvedLabel = formatted || displayName;
        }

        setSearchQuery(resolvedLabel);
        panToPin(lat, lng, 17);
        onSelectLocation({ lat, lng, placeId: place.id || prediction.placeId }, resolvedLabel, true);
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSearchError(true);
      }
    },
    [onSelectLocation, panToPin]
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const clicked = ev.detail.latLng;
      if (!clicked) return;
      const lat = Math.round(clicked.lat * 1_000_000) / 1_000_000;
      const lng = Math.round(clicked.lng * 1_000_000) / 1_000_000;
      panToPin(lat, lng, 16);
      onSelectLocation({ lat, lng }, formatCoordsLabel(lat, lng, lang), false);
    },
    [lang, onSelectLocation, panToPin]
  );

  const handleMarkerDragEnd = useCallback(
    (ev: MarkerDragEventCompat) => {
      if (!ev.latLng) return;
      const lat = Math.round(ev.latLng.lat() * 1_000_000) / 1_000_000;
      const lng = Math.round(ev.latLng.lng() * 1_000_000) / 1_000_000;
      panToPin(lat, lng, 16);
      onSelectLocation({ lat, lng }, formatCoordsLabel(lat, lng, lang), false);
    },
    [lang, onSelectLocation, panToPin]
  );

  const activePin = value ?? DEFAULT_TANZANIA_CENTER;
  const mapFailed =
    apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE;

  return (
    <div
      ref={containerRef}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Navigation className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{t.customerPortal.mapSectionTitle}</span>
        </div>
        {value && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{t.customerPortal.mapPinBadge}</span>
          </span>
        )}
      </div>

      {/* Places API (New) Search Box */}
      <div className="relative">
        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onFocus={() => {
            if (suggestions.length > 0) setDropdownOpen(true);
          }}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            if (e.target.value.trim().length >= 2) setDropdownOpen(true);
          }}
          placeholder={t.customerPortal.mapSearchPlaceholder}
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
        />
        {searchLoading ? (
          <Loader2 className="h-3.5 w-3.5 text-emerald-600 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
        ) : (
          searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSuggestions([]);
                setDropdownOpen(false);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label={t.common.close}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )
        )}

        {dropdownOpen && suggestions.length > 0 && (
          <ul className="absolute left-0 right-0 top-full mt-1 z-30 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
            {suggestions.map((sug, idx) => {
              const pred = sug.placePrediction;
              const labelText = pred?.text?.text?.trim();
              if (!pred || !labelText) return null;
              return (
                <li key={pred.placeId || `${labelText}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => void handleSelectSuggestion(sug)}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-start gap-2 transition-colors"
                  >
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span className="text-slate-800 dark:text-slate-100 leading-snug">
                      {labelText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {searchError && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-2.5 py-1.5">
          <span>{t.customerPortal.mapSearchFailed}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setSearchError(false);
              setRetryTick((n) => n + 1);
            }}
            className="font-semibold underline shrink-0"
          >
            {t.customerPortal.mapRetryBtn}
          </button>
        </div>
      )}

      {/* Interactive Bolt-Style Pin Dropper Map */}
      {mapFailed ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          {t.customerPortal.mapUnavailableFallback}
        </div>
      ) : (
        <div className="relative w-full h-56 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-800">
          <GoogleMap
            id="customer-delivery-picker"
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={activePin}
            defaultZoom={value ? 17 : 13}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={true}
            onClick={handleMapClick}
            className="w-full h-full"
          >
            <AdvancedMarker
              position={activePin}
              draggable={true}
              onDragEnd={handleMarkerDragEnd}
              title={t.customerPortal.mapSectionTitle}
            >
              <Pin
                background="#059669"
                borderColor="#064e3b"
                glyphColor="#ffffff"
                scale={1.15}
              />
            </AdvancedMarker>
          </GoogleMap>
        </div>
      )}

      {/* Coordinate / Instructions Footer */}
      <div className="flex items-start justify-between gap-2 text-[11px]">
        {value ? (
          <div className="text-emerald-800 dark:text-emerald-300 font-medium flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t.customerPortal.mapPinLocked}:{' '}
              <span className="font-mono">
                {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
              </span>
            </span>
          </div>
        ) : (
          <p className="text-slate-500 dark:text-slate-400 leading-snug">
            {t.customerPortal.mapPinPrompt}
          </p>
        )}
      </div>
    </div>
  );
}

export function DeliveryMapPicker(props: DeliveryMapPickerProps) {
  const t = getDictionary(props.lang);

  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-3 text-xs text-slate-600 dark:text-slate-300">
        {t.customerPortal.mapUnavailableFallback}
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      language={props.lang === 'sw' ? 'sw' : 'en'}
      region="TZ"
      libraries={['places', 'marker']}
    >
      <DeliveryMapPickerInner {...props} />
    </APIProvider>
  );
}
