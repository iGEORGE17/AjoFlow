"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "../lib/api-fetch";

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: "active" | "inactive" | "suspended";
}

type AuthState = "loading" | "authenticated" | "unauthenticated" | "error";
type AuthContextValue = {
  user: AuthenticatedUser | null;
  state: AuthState;
  error: string | null;
  reloadUser: () => Promise<void>;
  /** Replaces the signed-in user's details (after a profile change) without reloading the page. */
  updateUser: (user: AuthenticatedUser) => void;
  logout: () => Promise<void>;
};

type AuthApiResponse<T> = {
  success?: boolean;
  data?: T;
  error?: { message?: string };
};

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_USER_STORAGE_KEY = "ajoflow_authenticated_user";
const PENDING_INVITATION_PATH_KEY = "ajoflow_pending_invitation_path";

function isAuthenticatedUser(value: unknown): value is AuthenticatedUser {
  if (typeof value !== "object" || value === null) return false;
  const user = value as Partial<AuthenticatedUser>;
  return (
    typeof user.id === "string" &&
    typeof user.fullName === "string" &&
    (typeof user.email === "string" || user.email === null) &&
    (typeof user.phone === "string" || user.phone === null) &&
    ["active", "inactive", "suspended"].includes(user.status ?? "")
  );
}

function readPersistedUser(): AuthenticatedUser | null {
  try {
    const storedUser = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);
    if (!storedUser) return null;

    const user: unknown = JSON.parse(storedUser);
    if (isAuthenticatedUser(user)) return user;

    window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
    return null;
  } catch (storageError) {
    console.warn("Unable to read the persisted AjoFlow user.", storageError);
    return null;
  }
}

function persistUser(user: AuthenticatedUser | null) {
  try {
    if (user) {
      window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
    }
  } catch (storageError) {
    console.warn("Unable to persist the AjoFlow user.", storageError);
  }
}

export function getUserInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return initials || "U";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [state, setState] = useState<AuthState>("loading");
  const [error, setError] = useState<string | null>(null);

  const reloadUser = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const response = await apiFetch("/api/v1/auth/me", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const result =
        (await response.json()) as AuthApiResponse<AuthenticatedUser>;

      if (response.status === 401) {
        if (pathname.startsWith("/join")) {
          try {
            window.sessionStorage.setItem(
              PENDING_INVITATION_PATH_KEY,
              `${window.location.pathname}${window.location.search}`,
            );
          } catch (storageError) {
            console.warn("Unable to preserve the invitation link during sign-in.", storageError);
          }
        }
        setUser(null);
        persistUser(null);
        setState("unauthenticated");
        router.replace("/");
        return;
      }
      if (!response.ok || result.success !== true || !result.data) {
        throw new Error(
          result.error?.message ?? "Unable to verify your session.",
        );
      }

      setUser(result.data);
      persistUser(result.data);
      setState("authenticated");
    } catch (requestError) {
      setUser(null);
      persistUser(null);
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to verify your session.",
      );
      setState("error");
    }
  }, [pathname, router]);

  useEffect(() => {
    if (pathname === "/") {
      setUser(null);
      setError(null);
      setState("unauthenticated");
      return;
    }
    const persistedUser = readPersistedUser();
    if (persistedUser) setUser(persistedUser);
    void reloadUser();
  }, [pathname, reloadUser]);

  const logout = useCallback(async () => {
    const response = await apiFetch("/api/v1/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    });
    const result = (await response.json()) as AuthApiResponse<{
      loggedOut: boolean;
    }>;
    if (!response.ok || result.success !== true) {
      throw new Error(result.error?.message ?? "Unable to sign out.");
    }

    setUser(null);
    persistUser(null);
    setState("unauthenticated");
    router.replace("/");
    router.refresh();
  }, [router]);

  const updateUser = useCallback((next: AuthenticatedUser) => {
    setUser(next);
    persistUser(next);
  }, []);

  const value = useMemo(
    () => ({ user, state, error, reloadUser, updateUser, logout }),
    [user, state, error, reloadUser, updateUser, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}

export function AuthGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { state, error, reloadUser } = useAuth();

  if (pathname === "/") return children;
  if (state === "authenticated") return children;
  if (state === "error") {
    return (
      <main
        role="alert"
        style={{
          display: "grid",
          minHeight: "100svh",
          placeContent: "center",
          gap: "1rem",
          padding: "2rem",
          textAlign: "center",
        }}
      >
        <p>{error}</p>
        <button onClick={() => void reloadUser()} type="button">
          Retry
        </button>
      </main>
    );
  }

  return (
    <main
      aria-busy="true"
      aria-label="Checking authentication"
      style={{
        display: "grid",
        minHeight: "100svh",
        placeContent: "center",
        color: "#315342",
        fontFamily: "Arial, sans-serif",
      }}
    >
      Checking your session…
    </main>
  );
}
