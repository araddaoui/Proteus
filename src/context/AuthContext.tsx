import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthenticatedUser, Capability, MembershipInfo, TenantRole } from '../types/auth';
import { resolveCapabilities, toUiRole } from '../types/auth';
import { isFirebaseConfigured, auth, signInWithGoogle, signOutGoogle } from '../services/firebase';
import { db } from '../services/db';

type AuthMode = 'signed_in' | 'sandbox';

interface AuthContextType {
  mode: AuthMode;
  user: AuthenticatedUser | null;
  firebaseUser: any;
  memberships: MembershipInfo[];
  activeTenantId: string | null;
  token: string | null;
  isLoggedIn: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  needsInvite: boolean;
  isFirebaseConfigured: boolean;
  loginWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  enterSandbox: () => void;
  redeemInvite: (code: string) => Promise<{ success: boolean; error?: string }>;
  switchTenant: (tenantId: string) => void;
  refreshMe: () => Promise<void>;
  reauthenticate: () => Promise<void>;
  getToken: (forceRefresh?: boolean) => Promise<string>;
  apiFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
  hasCapability: (capability: Capability) => boolean;
  canAcademicSignoff: boolean;
  canAdministrativeSignoff: boolean;
  canManageDecisions: boolean;
  canReviewEvidence: boolean;
  canTriggerJobs: boolean;
  canResetDemo: boolean;
  isStudent: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeMembership(stored: Record<string, unknown>, fallbackRole: TenantRole, fallbackTenantId: string): MembershipInfo {
  const tenantId = typeof stored.tenantId === 'string' && stored.tenantId ? stored.tenantId : fallbackTenantId;
  const role = (typeof stored.role === 'string' ? stored.role : fallbackRole) as TenantRole;
  const storedCapabilities = Array.isArray(stored.capabilities)
    ? stored.capabilities.filter((c): c is string => typeof c === 'string')
    : undefined;
  return {
    id: (typeof stored.membershipId === 'string' && stored.membershipId) || (typeof stored.id === 'string' && stored.id) || `${tenantId}:${role}`,
    tenantId,
    institutionName: typeof stored.institutionName === 'string' ? stored.institutionName : 'Institution',
    institutionShortName: typeof stored.institutionShortName === 'string' ? stored.institutionShortName : 'INST',
    role,
    title: typeof stored.title === 'string' && stored.title ? stored.title : 'Member',
    governingBodyAffiliation: typeof stored.governingBodyAffiliation === 'string' ? stored.governingBodyAffiliation : '',
    capabilities: resolveCapabilities(role, storedCapabilities),
  };
}

function normalizeServerUser(data: Record<string, unknown>): AuthenticatedUser {
  const memberships = Array.isArray(data.memberships)
    ? (data.memberships as Record<string, unknown>[]).map((m) =>
        normalizeMembership(m, (data.role as TenantRole) || 'faculty', (data.tenantId as string) || 'inst-1'),
      )
    : [];
  const tenantId = typeof data.tenantId === 'string' && data.tenantId ? data.tenantId : (memberships[0]?.tenantId || 'inst-1');
  const membership = memberships.find((m) => m.tenantId === tenantId) || memberships[0];
  const role = (membership?.role || (typeof data.role === 'string' ? data.role : 'faculty')) as TenantRole;
  return {
    uid: (typeof data.uid === 'string' && data.uid) || (typeof data.id === 'string' && data.id) || 'unknown',
    email: typeof data.email === 'string' ? data.email : '',
    displayName: (typeof data.displayName === 'string' && data.displayName) || (typeof data.name === 'string' && data.name) || 'User',
    ...(typeof data.avatarUrl === 'string' ? { avatarUrl: data.avatarUrl } : {}),
    role: toUiRole(role),
    title: membership?.title || (typeof data.title === 'string' ? data.title : 'Member'),
    tenantId,
    governingBodyAffiliation: membership?.governingBodyAffiliation || (typeof data.governingBodyAffiliation === 'string' ? data.governingBodyAffiliation : ''),
    capabilities: membership?.capabilities || resolveCapabilities(role),
    memberships: memberships.length > 0 ? memberships : (membership ? [membership] : []),
    isPlatformAdmin: data.isPlatformAdmin === true,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<AuthMode>('sandbox');
  const [firebaseUser, setFirebaseUser] = useState<any>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsInvite, setNeedsInvite] = useState(false);

  useEffect(() => {
    if (!auth) { setIsLoading(false); return; }
    const unsub = auth.onAuthStateChanged(async (fu) => {
      setFirebaseUser(fu);
      if (fu) {
        try {
          const t = await fu.getIdToken();
          setToken(t);
          const res = await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } });
          if (res.ok) {
            const body = await res.json();
            const payload = isRecord(body) && isRecord(body.data) ? body.data : body;
            const userData = isRecord(payload.user) ? { ...payload.user, memberships: payload.memberships, isPlatformAdmin: payload.isPlatformAdmin } : payload;
            setUser(normalizeServerUser(userData as Record<string, unknown>));
            setMode('signed_in');
            setNeedsInvite(false);
            setError(null);
          } else {
            const body = await res.text();
            let msg = 'Unable to load your account.';
            try { const p = JSON.parse(body); if (p?.error?.message) msg = p.error.message; } catch {}
            if (res.status === 401) msg = 'Your session expired. Please sign in again.';
            if (res.status === 403) { msg = 'You need an invite code to access Proteus.'; setNeedsInvite(true); }
            setError(msg);
            setUser(null);
          }
        } catch {
          setError('Unable to reach the server.');
          setUser(null);
        }
      } else {
        setToken(null);
        setUser(null);
        setMode('sandbox');
        setError(null);
      }
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  const loginWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth) {
      return { success: false, error: 'Firebase is not configured. Use sandbox mode.' };
    }
    try {
      await signInWithGoogle();
      return { success: true };
    } catch (e: any) {
      const msg = e?.code === 'auth/popup-closed-by-user' ? 'Sign-in popup was closed.' : (e?.message || 'Sign-in failed.');
      setError(msg);
      return { success: false, error: msg };
    }
  }, []);

  const logout = useCallback(async () => {
    await signOutGoogle();
    setUser(null);
    setToken(null);
    setMode('sandbox');
    setError(null);
  }, []);

  const enterSandbox = useCallback(() => {
    setMode('sandbox');
    setUser(null);
    setToken(null);
    setError(null);
    setNeedsInvite(false);
  }, []);

  const redeemInvite = useCallback(async (code: string) => {
    if (mode !== 'signed_in') return { success: false, error: 'Not signed in.' };
    if (!firebaseUser) return { success: false, error: 'Not signed in.' };
    const t = await firebaseUser.getIdToken();
    try {
      const res = await fetch('/api/v1/invites/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ code }),
      });
      const body = await res.text();
      if (!res.ok) {
        let msg = 'Redemption failed.';
        try { const p = JSON.parse(body); if (p?.error?.message) msg = p.error.message; } catch {}
        return { success: false, error: msg };
      }
      setNeedsInvite(false);
      await (async () => {
        const r = await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } });
        if (r.ok) {
          const b = await r.json();
          const payload = isRecord(b) && isRecord(b.data) ? b.data : b;
          const userData = isRecord(payload.user) ? { ...payload.user, memberships: payload.memberships, isPlatformAdmin: payload.isPlatformAdmin } : payload;
          setUser(normalizeServerUser(userData as Record<string, unknown>));
        }
      })();
      return { success: true };
    } catch {
      return { success: false, error: 'Network error.' };
    }
  }, [mode, firebaseUser]);

  const getToken = useCallback(async (forceRefresh = false) => {
    if (mode !== 'signed_in' || !firebaseUser) return '';
    const t = await firebaseUser.getIdToken(forceRefresh);
    setToken(t);
    return t;
  }, [mode, firebaseUser]);

  const localFallback = useCallback((path: string, method: string, init?: RequestInit): unknown => {
    const pathname = path.split('?')[0].replace(/\/+$/, '') || '/';
    if (method === 'GET') {
      if (pathname === '/kernel') return { kernel: { version: '1.0' } };
      if (pathname === '/config') return { aiEnabled: false };
      if (pathname === '/institutions') return db.institutions;
      if (pathname.startsWith('/institutions/')) return db.institutions.find((i: any) => i.id === pathname.split('/')[2]);
      if (pathname === '/overlay-packs') return db.overlayPacks;
      if (pathname.startsWith('/overlay-packs/')) return db.overlayPacks.find((p: any) => p.id === pathname.split('/')[2]);
      if (pathname === '/evidence') return db.evidenceClaims;
      if (pathname === '/evidence/staging') return db.evidenceStaging;
      if (pathname === '/decisions') return db.decisions;
      if (pathname === '/decisions/scenarios') return db.scenarios;
      if (pathname === '/decisions/stakeholders') return db.stakeholderImpacts;
      if (pathname === '/predictions') return db.predictions;
      if (pathname === '/red-flags') return db.redFlags;
      if (pathname === '/inputs/pulse') return db.pulseSurveys;
      if (pathname === '/inputs/shadow-ai') return db.shadowAiReports;
      if (pathname === '/jobs') return db.jobStatuses;
    }
    if (method === 'POST' && pathname === '/demo/reset') { db.resetToBaseline(); return { success: true }; }
    return { success: true, data: [], items: [] };
  }, []);

  const apiFetch = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    if (mode === 'sandbox') {
      const method = (init?.method || 'GET').toUpperCase();
      return localFallback(path, method, init) as T;
    }
    const t = await getToken();
    const res = await fetch(path, { ...init, headers: { ...(init?.headers || {}), ...(t ? { Authorization: `Bearer ${t}` } : {}), ...((init?.method && init.method !== 'GET' && !(init?.headers as any)?.['Content-Type']) ? { 'Content-Type': 'application/json' } : {}) } });
    const body = await res.text();
    if (!res.ok) {
      let code = `HTTP_${res.status}`;
      let msg = res.statusText;
      try { const p = JSON.parse(body); if (p?.error?.code) code = p.error.code; if (p?.error?.message) msg = p.error.message; } catch {}
      throw new Error(`${code}: ${msg}`);
    }
    if (!body) return null as T;
    const parsed = JSON.parse(body);
    return (parsed && parsed.data !== undefined ? parsed.data : parsed) as T;
  }, [mode, getToken, localFallback]);

  const value = useMemo<AuthContextType>(() => ({
    mode,
    user,
    firebaseUser,
    memberships: user?.memberships ?? [],
    activeTenantId: user?.tenantId ?? null,
    token,
    isLoggedIn: mode === 'signed_in' && user !== null,
    isAuthenticated: mode === 'signed_in' && user !== null,
    isLoading,
    error,
    needsInvite,
    isFirebaseConfigured,
    loginWithGoogle,
    logout,
    enterSandbox,
    redeemInvite,
    switchTenant: (tenantId: string) => {
      if (!user) return;
      const m = user.memberships.find((x) => x.tenantId === tenantId);
      if (!m) return;
      setUser({ ...user, tenantId: m.tenantId, role: toUiRole(m.role), title: m.title, capabilities: m.capabilities, governingBodyAffiliation: m.governingBodyAffiliation });
    },
    refreshMe: async () => {
      if (mode !== 'signed_in' || !firebaseUser) return;
      const t = await firebaseUser.getIdToken();
      setToken(t);
      const res = await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } });
      if (res.ok) {
        const body = await res.json();
        const payload = isRecord(body) && isRecord(body.data) ? body.data : body;
        const userData = isRecord(payload.user) ? { ...payload.user, memberships: payload.memberships, isPlatformAdmin: payload.isPlatformAdmin } : payload;
        setUser(normalizeServerUser(userData as Record<string, unknown>));
      }
    },
    reauthenticate: async () => {
      if (!firebaseUser || !auth) return;
      const { reauthenticateWithPopup, GoogleAuthProvider } = await import('firebase/auth');
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(firebaseUser, provider);
      const t = await firebaseUser.getIdToken(true);
      setToken(t);
    },
    getToken,
    apiFetch,
    hasCapability: (cap: Capability) => user?.capabilities.includes(cap) ?? false,
    canAcademicSignoff: user?.capabilities.includes('sign_academic') ?? false,
    canAdministrativeSignoff: user?.capabilities.includes('sign_administrative') ?? false,
    canManageDecisions: user?.capabilities.includes('edit_decisions') ?? false,
    canReviewEvidence: user?.capabilities.includes('read_evidence') ?? false,
    canTriggerJobs: user?.capabilities.includes('run_jobs') ?? false,
    canResetDemo: user?.capabilities.includes('reset_demo') ?? false,
    isStudent: user?.role === 'student',
  }), [mode, user, firebaseUser, token, isLoading, error, needsInvite, loginWithGoogle, logout, enterSandbox, redeemInvite, getToken, apiFetch]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be within AuthProvider');
  return context;
};
