import {
  AlertResponse,
  DashboardTrends,
  DatasetStats,
  GradeRequest,
  GradeResponse,
  PerformanceRequest,
  PerformanceResponse,
  PredictAllRequest,
  PredictAllResponse,
  RiskRequest,
  RiskResponse
} from '../types/mlTypes';

const ENV_BASE_URL = (import.meta.env.VITE_ML_API_URL ?? '').trim();
const ML_BASE_URL_CANDIDATES = [
  ENV_BASE_URL,
  'http://127.0.0.1:8001',
  'http://localhost:8001',
  'http://localhost:8000',
  'http://127.0.0.1:8000'
].filter((url, index, arr) => !!url && arr.indexOf(url) === index);

let activeBaseUrl = ML_BASE_URL_CANDIDATES[0] || 'http://127.0.0.1:8001';
let resolvingBaseUrl: Promise<string> | null = null;

let isMLLoading = false;
const loadingSubscribers = new Set<(loading: boolean) => void>();

const setLoadingState = (loading: boolean) => {
  isMLLoading = loading;
  loadingSubscribers.forEach((subscriber) => subscriber(loading));
};

export const getMLLoadingState = () => isMLLoading;

export const subscribeMLLoadingState = (subscriber: (loading: boolean) => void) => {
  loadingSubscribers.add(subscriber);
  subscriber(isMLLoading);
  return () => loadingSubscribers.delete(subscriber);
};

const parseApiError = async (response: Response) => {
  try {
    const payload = await response.json();
    if (typeof payload?.detail === 'string') return payload.detail;
    if (Array.isArray(payload?.detail)) return payload.detail.map((item: any) => item?.msg).filter(Boolean).join(', ');
  } catch {
    // Fall back to status text below.
  }
  return `ML API request failed (${response.status})`;
};

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 6000) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveBaseUrl = async () => {
  if (resolvingBaseUrl) {
    return resolvingBaseUrl;
  }

  resolvingBaseUrl = (async () => {
    const candidates = [activeBaseUrl, ...ML_BASE_URL_CANDIDATES.filter((url) => url !== activeBaseUrl)];

    for (let round = 0; round < 3; round += 1) {
      for (const candidate of candidates) {
        try {
          const response = await fetchWithTimeout(`${candidate}/api/health`, { method: 'GET' }, 6000);
          if (!response.ok) continue;
          const payload = await response.json();
          if (payload?.service === 'mitm-eduos-fastapi-ml' || payload?.models_ready !== undefined || payload?.status) {
            activeBaseUrl = candidate;
            return candidate;
          }
        } catch {
          // Try next candidate.
        }
      }

      // Backend can take a while during model warm-up. Retry before surfacing a fetch error.
      await sleep(1200 * (round + 1));
    }

    // Return current best guess and let request-level retries continue probing.
    return activeBaseUrl;
  })();

  try {
    return await resolvingBaseUrl;
  } finally {
    resolvingBaseUrl = null;
  }
};

const request = async <T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> => {
  setLoadingState(true);
  try {
    const baseUrl = await resolveBaseUrl();
    const candidateBaseUrls = [baseUrl, ...ML_BASE_URL_CANDIDATES.filter((url) => url !== baseUrl)];
    let response: Response | null = null;
    let lastError: unknown = null;

    for (const candidate of candidateBaseUrls) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          response = await fetchWithTimeout(`${candidate}${endpoint}`, {
            method: options.method || 'GET',
            headers: {
              'Content-Type': 'application/json',
              ...(options.headers || {})
            },
            ...options
          }, 8000);
          activeBaseUrl = candidate;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < 2) {
            await sleep(1200 * (attempt + 1));
          }
        }
      }

      if (response) break;
    }

    if (!response) {
      throw lastError instanceof Error ? lastError : new Error('Failed to fetch');
    }

    if (!response.ok) {
      throw new Error(await parseApiError(response));
    }

    return (await response.json()) as T;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `Cannot reach ML API at ${activeBaseUrl}.`;
    if (message.toLowerCase().includes('failed to fetch')) {
      throw new Error(
        `Cannot reach ML API at ${activeBaseUrl}. Check backend status/CORS and try http://127.0.0.1:8001 as VITE_ML_API_URL. Root error: ${message}`
      );
    }
    throw new Error(message);
  } finally {
    setLoadingState(false);
  }
};

export const predictAll = async (data: PredictAllRequest): Promise<PredictAllResponse> => {
  return request<PredictAllResponse>('/api/predict/all', {
    method: 'POST',
    body: JSON.stringify(data)
  });
};

export const predictRisk = async (data: RiskRequest): Promise<RiskResponse> => {
  return request<RiskResponse>('/api/predict/risk', {
    method: 'POST',
    body: JSON.stringify(data)
  });
};

export const predictGrade = async (data: GradeRequest): Promise<GradeResponse> => {
  return request<GradeResponse>('/api/predict/grade', {
    method: 'POST',
    body: JSON.stringify(data)
  });
};

export const predictPerformance = async (data: PerformanceRequest): Promise<PerformanceResponse> => {
  return request<PerformanceResponse>('/api/predict/performance', {
    method: 'POST',
    body: JSON.stringify(data)
  });
};

export const checkAlerts = async (students: RiskRequest[]): Promise<AlertResponse> => {
  return request<AlertResponse>('/api/alerts/check', {
    method: 'POST',
    body: JSON.stringify({ students })
  });
};

export const getDatasetStats = async (): Promise<DatasetStats> => {
  return request<DatasetStats>('/api/dataset/stats');
};

export const getDashboardTrends = async (): Promise<DashboardTrends> => {
  return request<DashboardTrends>('/api/dashboard/trends');
};
