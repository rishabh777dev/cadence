/**
 * Auth facade and context powered by Supabase.
 * Exposes the current user, loading state, sign-in/sign-up/sign-out actions,
 * and a Guest Mode allowing users to explore the app without signing in.
 */

import type { Session } from "@supabase/supabase-js";
import * as WebBrowser from "expo-web-browser";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { clearKeyboardSession } from "@/lib/keyboard-bridge";
import { getPref, setPref } from "@/lib/storage";
import { supabase } from "@/lib/supabase";
import { clearOverlaySession } from "../../modules/cadence-overlay";

WebBrowser.maybeCompleteAuthSession();

export type SocialProvider = "google" | "github" | "apple";

export interface CadenceUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
}

interface AuthState {
  user: CadenceUser | null;
  /** True until the cached session and guest mode preference have resolved on launch. */
  loading: boolean;
  /** True when an authenticated account session exists. */
  signedIn: boolean;
  /** True when the user opted to enter the app without signing in. */
  isGuest: boolean;
  /** Enter guest mode without signing in. */
  continueAsGuest: () => void;
  /** Clear guest mode (e.g. from profile to return to sign-in). */
  leaveGuestMode: () => void;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string,
  ) => Promise<{ error?: string }>;
  signInWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error?: string }>;
  signInWith: (provider: SocialProvider) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

function parseUrlParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const extract = (str: string) => {
    for (const part of str.split("&")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const key = part.slice(0, eq);
      const val = part.slice(eq + 1);
      if (key && val) {
        try {
          params[decodeURIComponent(key)] = decodeURIComponent(val);
        } catch {
          params[key] = val;
        }
      }
    }
  };

  const qIdx = url.indexOf("?");
  const hIdx = url.indexOf("#");
  if (qIdx !== -1) {
    const end = hIdx > qIdx ? hIdx : url.length;
    extract(url.slice(qIdx + 1, end));
  }
  if (hIdx !== -1) {
    extract(url.slice(hIdx + 1));
  }
  return params;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [guestLoading, setGuestLoading] = useState(true);
  const [isGuest, setIsGuest] = useState(false);

  useEffect(() => {
    let active = true;

    // Load guest mode preference
    void getPref("guest_mode").then((val) => {
      if (active) {
        setIsGuest(val === "true");
        setGuestLoading(false);
      }
    });

    // Check existing Supabase session
    void supabase.auth
      .getSession()
      .then(({ data: { session: initialSession } }) => {
        if (active) {
          setSession(initialSession);
          setSessionLoading(false);
        }
      });

    // Listen to real-time auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      if (active) {
        setSession(currentSession);
        if (currentSession) {
          setIsGuest(false);
          void setPref("guest_mode", "false");
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const continueAsGuest = useCallback(() => {
    setIsGuest(true);
    void setPref("guest_mode", "true");
  }, []);

  const leaveGuestMode = useCallback(() => {
    setIsGuest(false);
    void setPref("guest_mode", "false");
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, fullName?: string) => {
      const cleanEmail = email.trim();
      console.log(`[Supabase Auth] Signing up user: ${cleanEmail}`);
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: fullName?.trim() || cleanEmail.split("@")[0],
          },
        },
      });

      if (error) {
        console.error("[Supabase Auth Error] Sign up failed:", error.message);
        return { error: error.message };
      }

      // If active session was returned immediately
      if (data.session) {
        console.log(
          `[Supabase Auth] Sign up successful with immediate session for ${cleanEmail}`,
        );
        setSession(data.session);
        setIsGuest(false);
        void setPref("guest_mode", "false");
        return {};
      }

      // If email confirmation is enabled on Supabase, data.session is null.
      // Our database trigger immediately auto-confirms new users, so sign in now.
      console.log(
        "[Supabase Auth] Auto-confirming session via password authentication...",
      );
      const { data: signInData, error: signInErr } =
        await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

      if (signInErr) {
        console.error(
          "[Supabase Auth Error] Auto-login after sign-up failed:",
          signInErr.message,
        );
        return {
          error:
            signInErr.message ||
            "Account created! Please verify your email or sign in.",
        };
      }

      if (signInData.session) {
        console.log(`[Supabase Auth] Session established for ${cleanEmail}`);
        setSession(signInData.session);
        setIsGuest(false);
        void setPref("guest_mode", "false");
        return {};
      }

      return {};
    },
    [],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim();
      console.log(`[Supabase Auth] Signing in user: ${cleanEmail}`);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        console.error("[Supabase Auth Error] Sign in failed:", error.message);
        return { error: error.message };
      }

      if (data.session) {
        console.log(`[Supabase Auth] Sign in successful for ${cleanEmail}`);
        setSession(data.session);
        setIsGuest(false);
        void setPref("guest_mode", "false");
      }
      return {};
    },
    [],
  );

  const signInWith = useCallback(async (provider: SocialProvider) => {
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: provider as "google" | "github" | "apple",
        options: {
          redirectTo: "cadence://",
          skipBrowserRedirect: true,
        },
      });

      if (error) {
        return { error: error.message };
      }

      if (data?.url) {
        const res = await WebBrowser.openAuthSessionAsync(
          data.url,
          "cadence://",
        );
        if (res.type === "success" && res.url) {
          const params = parseUrlParams(res.url);
          if (params.error_description || params.error) {
            console.error(
              `[Supabase OAuth Error] ${provider} redirect error:`,
              params.error_description || params.error,
            );
            return {
              error:
                params.error_description ||
                params.error ||
                `${provider} authentication failed.`,
            };
          }
          if (params.code) {
            const { data: sessionData, error: exchErr } =
              await supabase.auth.exchangeCodeForSession(params.code);
            if (exchErr) {
              return { error: exchErr.message };
            }
            if (sessionData.session) {
              setSession(sessionData.session);
            }
            setIsGuest(false);
            void setPref("guest_mode", "false");
            return {};
          }
          if (params.access_token && params.refresh_token) {
            const { data: sessionData, error: setErr } =
              await supabase.auth.setSession({
                access_token: params.access_token,
                refresh_token: params.refresh_token,
              });
            if (setErr) {
              console.error(
                "[Supabase OAuth Error] setSession failed:",
                setErr.message,
              );
              return { error: setErr.message };
            }
            if (sessionData.session) {
              console.log(
                `[Supabase OAuth] ${provider} session successfully active`,
              );
              setSession(sessionData.session);
            }
            setIsGuest(false);
            void setPref("guest_mode", "false");
            return {};
          }
          return { error: `${provider} sign-in did not complete.` };
        } else if (res.type === "cancel" || res.type === "dismiss") {
          return {
            error: "Sign-in cancelled.",
          };
        }
      }
      return { error: "Could not start OAuth sign-in." };
    } catch (err: unknown) {
      console.error("[Supabase OAuth Exception]", err);
      return {
        error: err instanceof Error ? err.message : "OAuth sign-in failed",
      };
    }
  }, []);

  const signOut = useCallback(async () => {
    setIsGuest(false);
    void setPref("guest_mode", "false");
    clearOverlaySession();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    clearKeyboardSession();
  }, []);

  const user: CadenceUser | null = session?.user
    ? {
        id: session.user.id,
        email: session.user.email || "",
        name:
          (session.user.user_metadata?.full_name as string) ||
          (session.user.user_metadata?.name as string) ||
          session.user.email?.split("@")[0] ||
          "Cadence User",
        image:
          (session.user.user_metadata?.avatar_url as string) ||
          (session.user.user_metadata?.picture as string) ||
          null,
      }
    : null;

  const signedIn = !!session?.user;
  const loading = sessionLoading || guestLoading;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signedIn,
        isGuest: !signedIn && isGuest,
        continueAsGuest,
        leaveGuestMode,
        signUpWithEmail,
        signInWithEmail,
        signInWith,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
