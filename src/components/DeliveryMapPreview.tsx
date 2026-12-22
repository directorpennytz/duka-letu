import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation } from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

interface DeliveryMapPreviewProps {
  lang: Language;
  lat: number;
  lng: number;
  address: string;
  customerName: string;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

function DeliveryMapPreviewCanvas({
  lat,
  lng,
  customerName,
}: {
  lat: number;
  lng: number;
  customerName: string;
}) {
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return null;
  }

  return (
    <div className="relative w-full h-52 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-800">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        center={{ lat, lng }}
        zoom={16}
        gestureHandling="cooperative"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={true}
        className="w-full h-full"
      >
        <AdvancedMarker position={{ lat, lng }} title={customerName}>
          <Pin background="#2563eb" borderColor="#1e3a8a" glyphColor="#ffffff" scale={1.15} />
        </AdvancedMarker>
      </GoogleMap>
    </div>
  );
}

export function DeliveryMapPreview({
  lang,
  lat,
  lng,
  address,
  customerName,
}: DeliveryMapPreviewProps) {
  const t = getDictionary(lang);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${lat},${lng}`
  )}`;

  return (
    <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
          <MapPin className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span>{t.orders.mapPinnedLocation}</span>
        </div>
        <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
          {lat.toFixed(5)}, {lng.toFixed(5)}
        </span>
      </div>

      {MAPS_API_KEY && (
        <APIProvider
          apiKey={MAPS_API_KEY}
          language={lang === 'sw' ? 'sw' : 'en'}
          region="TZ"
          libraries={['marker']}
        >
          <DeliveryMapPreviewCanvas lat={lat} lng={lng} customerName={customerName} />
        </APIProvider>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs text-slate-600 dark:text-slate-300 min-w-0 truncate flex-1">
          {address}
        </div>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors shrink-0"
        >
          <Navigation className="h-3.5 w-3.5" />
          <span>{t.orders.mapOpenDirections}</span>
          <ExternalLink className="h-3 w-3 opacity-80" />
        </a>
      </div>
    </div>
  );
}
