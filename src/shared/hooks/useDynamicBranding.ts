import { useCallback, useEffect, useState } from 'react';

export interface DynamicBrandingState {
  companyId: number | null;
  globalLogoUrl: string;
  globalBackgroundUrl: string;
  companyLogoUrl: string;
  companyBackgroundUrl: string;
  logoUrl: string;
  backgroundUrl: string;
  loading: boolean;
  refresh: () => Promise<void>;
}

const BRANDING_UPDATE_EVENT = 'urutau:dynamic-branding-updated';

const SAFE_BRANDING_URL_RE = /^\/uploads\/hot-storage\/[a-zA-Z0-9._-]+\.(?:webp|png|jpg|jpeg)$/i;

function sanitizeClientBrandingUrl(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val || val.includes('..') || !SAFE_BRANDING_URL_RE.test(val)) {
    return '';
  }
  return val;
}

export function resolveBrandingFallback(
  companyUrl?: string | null,
  globalUrl?: string | null
): string {
  const tenantVal = sanitizeClientBrandingUrl(companyUrl);
  if (tenantVal) return tenantVal;
  const globalVal = sanitizeClientBrandingUrl(globalUrl);
  if (globalVal) return globalVal;
  return '';
}

export function broadcastDynamicBrandingUpdate(detail?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BRANDING_UPDATE_EVENT, { detail: detail || {} }));
}

export async function uploadBrandingAssetToHotStorage(
  file: File,
  options: {
    uploadType: 'brand_logo' | 'brand_background';
    companyId?: number | null;
  }
): Promise<{ relativePath: string; fileId: string }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('uploadType', options.uploadType);
  formData.append('hotStorage', 'true');
  formData.append('storageTier', 'hot_local');
  if (options.companyId && Number.isInteger(options.companyId) && options.companyId > 0) {
    formData.append('companyId', String(options.companyId));
  }

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    body: formData
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.ok) {
    throw new Error(json?.erro || 'Falha ao enviar imagem para o Hot Storage.');
  }

  const relativePath = String(json?.file?.relativePath || json?.accessUrl || '').trim();
  if (!relativePath.startsWith('/uploads/hot-storage/')) {
    throw new Error('URL relativa do Hot Storage nao foi retornada pelo servidor.');
  }

  return {
    relativePath,
    fileId: String(json?.file?.id || '')
  };
}

export function useDynamicBranding(params?: {
  companyId?: number | null;
  slug?: string | null;
}): DynamicBrandingState {
  const companyId =
    params?.companyId && Number.isInteger(Number(params.companyId)) && Number(params.companyId) > 0
      ? Number(params.companyId)
      : null;
  const slug = String(params?.slug || '').trim().toLowerCase();

  const [globalLogoUrl, setGlobalLogoUrl] = useState<string>('');
  const [globalBackgroundUrl, setGlobalBackgroundUrl] = useState<string>('');
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string>('');
  const [companyBackgroundUrl, setCompanyBackgroundUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const fetchEffectiveBranding = useCallback(async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (companyId) {
        query.set('companyId', String(companyId));
      } else if (slug) {
        query.set('slug', slug);
      }
      const qs = query.toString();
      const url = qs ? `/api/branding/effective?${qs}` : '/api/branding/effective';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (!json?.ok || !json?.branding) return;

      const b = json.branding;
      setGlobalLogoUrl(String(b.global_logo_url || '').trim());
      setGlobalBackgroundUrl(String(b.global_background_url || '').trim());
      setCompanyLogoUrl(String(b.company_logo_url || '').trim());
      setCompanyBackgroundUrl(String(b.company_background_url || '').trim());
    } catch {
    } finally {
      setLoading(false);
    }
  }, [companyId, slug]);

  useEffect(() => {
    fetchEffectiveBranding();
  }, [fetchEffectiveBranding]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUpdate = () => {
      fetchEffectiveBranding();
    };
    window.addEventListener(BRANDING_UPDATE_EVENT, handleUpdate);
    return () => {
      window.removeEventListener(BRANDING_UPDATE_EVENT, handleUpdate);
    };
  }, [fetchEffectiveBranding]);

  const logoUrl = resolveBrandingFallback(companyLogoUrl, globalLogoUrl);
  const backgroundUrl = resolveBrandingFallback(companyBackgroundUrl, globalBackgroundUrl);

  return {
    companyId,
    globalLogoUrl,
    globalBackgroundUrl,
    companyLogoUrl,
    companyBackgroundUrl,
    logoUrl,
    backgroundUrl,
    loading,
    refresh: fetchEffectiveBranding
  };
}
