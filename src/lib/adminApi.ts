// Admin API client — separate token and storage from the user API.
const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:3000/api');

export type AdminRole = 'super_admin' | 'admin' | 'moderator';

export interface AdminSessionUser {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
}

const getAdminToken = (): string | null => localStorage.getItem('admin_access_token');
const setAdminToken = (token: string): void => localStorage.setItem('admin_access_token', token);
const removeAdminToken = (): void => {
  localStorage.removeItem('admin_access_token');
  localStorage.removeItem('admin_user');
};
const getStoredAdmin = (): AdminSessionUser | null => {
  const admin = localStorage.getItem('admin_user');
  try { return admin ? JSON.parse(admin) : null; } catch { return null; }
};
const setStoredAdmin = (admin: AdminSessionUser) => localStorage.setItem('admin_user', JSON.stringify(admin));

export class AdminApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

/** Typed request to /api/admin{path}. Throws AdminApiError with the server's message. */
export async function adminRequest<T = unknown>(path: string, opts: { method?: string; body?: unknown; query?: Query } = {}): Promise<T> {
  const token = getAdminToken();
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  const qs = params.toString() ? `?${params}` : '';
  const res = await fetch(`${API_URL}/admin${path}${qs}`, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    removeAdminToken();
    window.dispatchEvent(new CustomEvent('admin:logout'));
  }
  if (!res.ok) {
    const msg = data.error || (Array.isArray(data.errors) && data.errors[0]?.msg) || 'Request failed';
    throw new AdminApiError(res.status, msg, data.code);
  }
  return data as T;
}

/** Shorthand for the platform admin API (/api/admin/platform). */
export const platformApi = <T = unknown>(path: string, opts: { method?: string; body?: unknown; query?: Query } = {}) =>
  adminRequest<T>(`/platform${path}`, opts);

const RANK: Record<AdminRole, number> = { moderator: 1, admin: 2, super_admin: 3 };
/** Mirrors the backend permission matrix (docs/ADMIN_AUDIT.md) — only for hiding UI; the server enforces it. */
export const hasRole = (admin: AdminSessionUser | null | undefined, min: AdminRole) => Boolean(admin && RANK[admin.role] >= RANK[min]);
export const currentAdmin = () => getStoredAdmin();

export const adminAuthApi = {
  async login(email: string, password: string) {
    const result = await adminRequest<{ admin: AdminSessionUser; accessToken: string }>('/auth/login', { body: { email, password } })
      .catch((e: AdminApiError) => { throw new Error(e.message || 'Invalid email or password'); });
    setAdminToken(result.accessToken);
    setStoredAdmin(result.admin);
    return result;
  },

  async logout() {
    try {
      await adminRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Session may already be gone; local logout still happens.
    } finally {
      removeAdminToken();
    }
  },

  async getMe() {
    if (!getAdminToken()) return null;
    try {
      const admin = await adminRequest<AdminSessionUser>('/auth/me');
      setStoredAdmin(admin);
      return admin;
    } catch (e) {
      if (e instanceof AdminApiError) { removeAdminToken(); return null; }
      return getStoredAdmin();
    }
  },

  async changePassword(currentPassword: string, newPassword: string) {
    return adminRequest('/auth/change-password', { body: { currentPassword, newPassword } });
  },

  getSession() {
    const token = getAdminToken();
    const admin = getStoredAdmin();
    return token && admin ? { admin, token } : null;
  },

  isAuthenticated() {
    return !!getAdminToken();
  },
};

export default { auth: adminAuthApi, request: adminRequest, platform: platformApi };
