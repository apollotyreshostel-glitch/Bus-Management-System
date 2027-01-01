import axios from 'axios';

const DEFAULT_PROD_API_ORIGIN = 'https://bus-management-system-atm2.onrender.com';
const rawOrigin = (import.meta.env.VITE_API_URL || (import.meta.env.PROD ? DEFAULT_PROD_API_ORIGIN : ''))
  .trim()
  .replace(/\/+$/, '');

export const API_ORIGIN = rawOrigin.replace(/\/api$/, '');
export const API_BASE_URL = API_ORIGIN ? `${API_ORIGIN}/api` : '/api';

export function resolveAssetUrl(url) {
  if (!url) return null;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return API_ORIGIN ? `${API_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}` : url;
}

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30000 });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (e) => {
    if (e.response?.status === 401 && !String(e.config?.url).includes('/auth/login')) {
      localStorage.removeItem('token');
      window.dispatchEvent(new Event('auth:expired'));
    }
    return Promise.reject(e);
  }
);

export const errMsg = (e) => e?.response?.data?.message || (e?.code === 'ECONNABORTED' ? 'Request timed out' : e?.message) || 'Something went wrong';

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadFile(url, params, filename, method = 'get', data) {
  const r = await api.request({ url, method, params, data, responseType: 'blob' });
  saveBlob(r.data, filename);
}

export default api;
