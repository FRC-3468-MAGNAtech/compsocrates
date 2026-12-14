"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { rosterStamp } from "@/lib/roster-stamp";
import { PROFILE_RETRY_MS, readFailureMeansNoProfile } from "@/lib/profile-read-failure";
import { clearLegacyCache } from "@/lib/legacy-cache";
import { clearCsImportCache } from "@/lib/cs-import-cache";
import { clearTeamLabelCache } from "@/lib/team-label-cache";
import {
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword as firebaseUpdatePassword,
  updateProfile as firebaseUpdateProfile,
  type AuthCredential,
  type AuthError,
  type User as FirebaseUser,
} from "firebase/auth";
import { doc, onSnapshot, setDoc } from "@/lib/firebase/metered";
import type { CsUserDoc } from "@/data/cs/types";
import { csUserToProfile, profilePatchToCsUser } from "@/data/cs/users";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { syncRoles } from "@/lib/team-enrollment";
import { clearSignInSyncMarker, syncRolesThrottled } from "@/lib/sign-in-sync";
import type { RoleId } from "@/lib/roles";
import type { AvatarChoice } from "@/lib/profile/config";
import type { CustomTheme } from "@/lib/custom-themes";
import { demoUntilOf } from "@/lib/demo/demo-sign-in";

const googleProvider = new GoogleAuthProvider();

/**
 * Mints/clears the HttpOnly session cookie Server Actions check (see
 * lib/server/require-user.ts) before serving FIRST API data — Server
 * Actions can't read the client Firebase SDK's auth state directly. Called
 * from the onAuthStateChanged effect below so it covers every sign-in path
 * (password, Google popup/redirect, and restoring a session on page load)
 * from one place, plus explicit sign-out. Best-effort: if this silently
 * fails, FIRST API calls just come back "unauthorized" like any other
 * server error, which pages already render as a normal error state.
 */
async function syncServerSession(user: FirebaseUser | null) {
  try {
    if (user) {
      const idToken = await user.getIdToken();
      await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
    } else {
      await fetch("/api/auth/session", { method: "DELETE" });
    }
  } catch {
    // ignore — see doc comment above
  }
}

export type UserDoc = {
  /** The legal name (T-324). */
  name: string;
  /** T-324: optional; shown in place of `name` when set (`shownName`). Kept the same on every program's user document by the identity sync. */
  preferredName?: string;
  email: string;
  teamId: string;
  primaryRole: RoleId;
  secondaryRoles: RoleId[];
  isAdmin: boolean;
  /** Set only by app/api/auth/sync-roles (Admin SDK). Clients can never write this (firestore.rules). */
  /** P20: the TEAM owner (a mirror of teams/{teamId}.ownerUid, written only by the server routes in the same transaction). Authoritative is `ownerUid`; see lib/team-owner.ts. */
  isOwner: boolean;
  /** P20: a PLATFORM owner (a uid in RELEASE_OWNER_UIDS or a verified email in RELEASE_OWNER_EMAILS, set by app/api/auth/sync-roles). Approves applications, switches team creation, force-transfers for recovery. Clients can never write it. */
  isPlatformOwner?: boolean;
  themeId: string;
  /** P18: "light" | "dark" | "system". Separate from themeId; absent until the user first picks one (then this browser's, or the system's, applies). Ignored while a pride theme is active. */
  colorMode?: "light" | "dark" | "system";
  /** P32: how strongly a gradient / pride theme's painted page shows (Settings > Appearance > Gradient intensity). Absent means the default, Vivid. Their own to write (the own-profile update rule has no key allowlist). */
  gradientIntensity?: "subtle" | "normal" | "vivid";
  /** T-006 step 3: the account's own gradient themes (at most 5), synced across devices; `themeId` may name one (`custom-xxxxxxxx`). Absent = none. See lib/custom-themes.ts. */
  customThemes?: CustomTheme[];
  /** T-006: the font choice (config/fonts.ts id), synced across devices. Absent = this device's choice (or the default). */
  fontId?: string;
  /** P14: when the user last opened the Changelog (a Firestore Timestamp; absent until they first do) — drives the unread dot on its nav item. */
  lastSeenChangelogAt?: unknown;
  /** FIX3: the layered-glass level (0.3-2, 1 = default), saved per user so it follows them across devices. See lib/glass-layer.tsx. */
  glassLayerLevel?: number;
  /** P24: the practice workspace's form width as a share (0-1) of the workspace, saved per user. See lib/workspace/use-workspace-prefs.ts. */
  workspaceFormWidth?: number;
  /** P24: on phones, the video's share (0-1) of the practice workspace's height. */
  workspacePhoneSplit?: number;
  /** P25: the member's avatar choice, mirrored from their profile so teammates (and the limited "private profile" card) can show it. Absent = initials. */
  avatar?: AvatarChoice;
  /** For a program that allows several teams per account: the ids of the account teams this member may view as. Absent or empty: all of them. */
  assignedTeamIds?: string[];
  /** D1 (CS profile fields, additive): kept from the CS user doc. */
  bio?: string;
  photoURL?: string;
  profileVisibility?: "team" | "public" | "private";
  profileComplete?: boolean;
  experiencedScout?: boolean;
  preferredDashboard?: string;
};

export type GoogleLinkPrompt = { email: string };

export type AuthContextValue = {
  user: FirebaseUser | null;
  profile: UserDoc | null;
  /** True until the initial auth state (and, if signed in, the profile doc) has loaded. */
  loading: boolean;
  firebaseReady: boolean;
  /** Provider ids from user.providerData (e.g. "password", "google.com") — kept as explicit state since a provider link mutates the same User object in place, which wouldn't otherwise trigger a re-render. */
  linkedProviders: string[];
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  linkGoogle: () => Promise<void>;
  /** Creates the Firebase Auth account only — no team yet. The caller follows up with joinTeam()/createTeam() from lib/team-enrollment.ts. */
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  updateUserProfile: (patch: Partial<Pick<UserDoc, "name" | "preferredName" | "themeId" | "colorMode" | "gradientIntensity" | "avatar" | "customThemes" | "fontId">>) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  /** FIX2: this account's email is in RELEASE_OWNER_EMAILS but isn't verified yet, so owner access hasn't been applied. Drives the "Verify your email to activate owner access" notice. */
  ownerPendingVerification: boolean;
  /** After the user clicks the verification link: reloads the account, refreshes the ID token, and re-runs the owner/admin sync, without a sign-out. */
  recheckOwnerAccess: () => Promise<void>;
  /** Set when a Google sign-in/link hits auth/account-exists-with-different-credential — the email already has a password account. Resolve it with completeGoogleLink(). */
  pendingGoogleLink: GoogleLinkPrompt | null;
  /** Signs in with the given password for pendingGoogleLink's email, then links the Google credential that triggered it. Clears pendingGoogleLink on success or failure. */
  completeGoogleLink: (password: string) => Promise<void>;
  dismissGoogleLinkPrompt: () => void;
  /** T-393: when this is a demo sign-in, the time (epoch ms) it ends; the provider signs out at that time. Null for a normal sign-in. */
  demoUntil: number | null;
  /** T-393: signs this browser tab in with the one-time token of an approved demo code. The sign-in is kept for this browser session only. */
  signInWithDemoToken: (token: string) => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);
/** T-380: the root program's value as `AuthProvider` gave it, so a part of another program's page can show the root program's data (`ProgramAuth`). */
export const RootAuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  // isFirebaseConfigured() is a pure, static check — folding it into the
  // initializer (rather than setting it from inside the effect below) means
  // the "not configured" case never needs a synchronous setState in an effect.
  const [authLoaded, setAuthLoaded] = useState(() => !isFirebaseConfigured());
  const [profileLoaded, setProfileLoaded] = useState(() => !isFirebaseConfigured());
  const [linkedProviders, setLinkedProviders] = useState<string[]>([]);
  const [pendingGoogleLink, setPendingGoogleLink] = useState<GoogleLinkPrompt | null>(null);
  const pendingGoogleCredential = useRef<AuthCredential | null>(null);
  // The raw CS user doc behind `profile` (D1/D10): writers need its role fields to keep CS's `role`/`roles` consistent.
  const rawUserDoc = useRef<CsUserDoc | null>(null);
  // Which account the held profile belongs to, and a counter that re-asks after a FAILED read that left nothing to show.
  const profileOwner = useRef<string | null>(null);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [ownerPendingVerification, setOwnerPendingVerification] = useState(false);
  const [demoUntil, setDemoUntil] = useState<number | null>(null);

  // `restore`: a session found again on page load (not a person signing in just now): the sync runs at most once per 10 minutes per browser session (lib/sign-in-sync.ts).
  const onSignedIn = async (signedInUser: FirebaseUser, opts: { restore?: boolean } = {}) => {
    setLinkedProviders(signedInUser.providerData.map((p) => p.providerId));
    await syncServerSession(signedInUser);
    // Grants platform-owner access (from RELEASE_OWNER_UIDS / RELEASE_OWNER_EMAILS) idempotently on
    // every sign-in. If it actually changed anything, the custom claims on
    // this session are stale until the token is force-refreshed.
    const { changed, ownerPendingVerification: pending } = await syncRolesThrottled(signedInUser.uid, syncRoles, { force: !opts.restore });
    setOwnerPendingVerification(pending);
    if (changed) {
      await signedInUser.getIdToken(true);
      await syncServerSession(signedInUser);
    }
  };

  const handleGoogleAuthError = (err: unknown): never => {
    const fbErr = err as AuthError;
    if (fbErr?.code === "auth/account-exists-with-different-credential") {
      const credential = GoogleAuthProvider.credentialFromError(fbErr);
      const email = (fbErr.customData?.email as string | undefined) ?? null;
      if (credential && email) {
        pendingGoogleCredential.current = credential;
        setPendingGoogleLink({ email });
      }
    }
    throw err;
  };

  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoaded(true);
      if (!u) {
        setProfile(null);
        setProfileLoaded(true);
        setLinkedProviders([]);
        setOwnerPendingVerification(false);
        void syncServerSession(null);
        return;
      }
      void onSignedIn(u, { restore: true });
    });
    return unsubscribe;
  }, []);

  // Catches the result of signInWithRedirect (the popup-blocked
  // fallback) once the page reloads after bouncing to Google and back —
  // signInWithPopup resolves inline at its call site instead, so this only
  // ever fires for the redirect path.
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    getRedirectResult(auth).catch((err) => {
      try {
        handleGoogleAuthError(err);
      } catch {
        // onSignedIn (via onAuthStateChanged) already covers the success
        // path; account-link conflicts are now in pendingGoogleLink for the
        // Login/Signup page to prompt for.
      }
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    // Deliberate: this effect re-subscribes whenever `user` changes, and
    // profileLoaded must flip back to false right away so a stale profile
    // from the *previous* user is never shown as this user's data while the
    // new subscription spins up.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProfileLoaded(false);
    let retry: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onSnapshot(
      doc(db, "users", user.uid),
      (snap) => {
        rawUserDoc.current = snap.exists() ? (snap.data() as CsUserDoc) : null;
        profileOwner.current = user.uid;
        setProfile(snap.exists() ? csUserToProfile(snap.id, snap.data() as CsUserDoc) : null);
        setProfileLoaded(true);
      },
      (err) => {
        // firestore.rules' `users/{uid}` read checks `resource.data.teamId`,
        // which throws (denying the read) when the doc doesn't exist yet —
        // exactly the "signed in but never finished team setup" case this
        // provider already has a `profile: null` path for. Without this
        // handler, onSnapshot's success callback simply never fires and
        // `profileLoaded` is stuck `false` forever, hanging every page on
        // its loading spinner — this treats that denial the same as "no
        // profile doc" so app/(app)/[program]/layout.tsx's redirect to /apply-to-team
        // can actually run.
        console.error("users/{uid} subscription failed:", err);
        if (readFailureMeansNoProfile(err)) {
          setProfile(null);
          setProfileLoaded(true);
          return;
        }
        // A FAILED read (the daily quota, a dropped network) says nothing about the account, so it is never "no profile": keep this account's last known profile, or stay on
        // the loading state and ask again in a minute. The quota banner explains; routing a member to the team setup screen would be wrong.
        if (profileOwner.current === user.uid) setProfileLoaded(true);
        retry = setTimeout(() => setProfileAttempt((n) => n + 1), PROFILE_RETRY_MS);
      }
    );
    return () => {
      unsubscribe();
      if (retry) clearTimeout(retry);
    };
  }, [user, profileAttempt]);

  // T-393: a demo sign-in ends at its `demoUntil` claim: read it from the token, then sign out on time (the rules and the server refuse it after that anyway).
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDemoUntil(null);
      return;
    }
    // A test double without the method has no claims, so no demo limit.
    void Promise.resolve(typeof user.getIdTokenResult === "function" ? user.getIdTokenResult() : null)
      .then((result) => {
        if (!result) return;
        if (cancelled) return;
        const until = demoUntilOf(result.claims);
        setDemoUntil(until);
        if (until !== null) timer = setTimeout(() => void signOut(auth), Math.max(0, until - Date.now()));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [user]);

  const signInWithDemoToken = async (token: string) => {
    // This tab only: closing the browser on the demo computer signs the Demo account out.
    await setPersistence(auth, browserSessionPersistence);
    const credential = await signInWithCustomToken(auth, token);
    await onSignedIn(credential.user);
  };

  const login = async (email: string, password: string) => {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    // Awaited (not left to the onAuthStateChanged effect above) so the
    // session cookie exists before the caller redirects into a page that
    // immediately calls a FIRST API Server Action — otherwise that first
    // call can race the cookie sync and come back "unauthorized".
    await onSignedIn(credential.user);
  };

  // A popup on every device, phones included (as the live CS app does). signInWithRedirect is only the popup-blocked
  // fallback: on phones it lands back signed out, because the browser keeps the auth domain's storage apart from this
  // site's (Safari's tracking prevention, Chrome's storage partitioning), so getRedirectResult finds nothing.
  const loginWithGoogle = async () => {
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      await onSignedIn(credential.user);
    } catch (err) {
      const fbErr = err as AuthError;
      if (fbErr?.code === "auth/popup-blocked") {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (fbErr?.code === "auth/popup-closed-by-user" || fbErr?.code === "auth/cancelled-popup-request") {
        return; // the user backed out on purpose — not an error to surface
      }
      handleGoogleAuthError(err);
    }
  };

  const linkGoogle = async () => {
    if (!auth.currentUser) throw new Error("Not signed in.");
    try {
      await linkWithPopup(auth.currentUser, googleProvider);
      setLinkedProviders(auth.currentUser.providerData.map((p) => p.providerId));
    } catch (err) {
      handleGoogleAuthError(err);
    }
  };

  const completeGoogleLink = async (password: string) => {
    if (!pendingGoogleLink || !pendingGoogleCredential.current) throw new Error("Nothing to link.");
    const credential = pendingGoogleCredential.current;
    try {
      const result = await signInWithEmailAndPassword(auth, pendingGoogleLink.email, password);
      await linkWithCredential(result.user, credential);
      setLinkedProviders(result.user.providerData.map((p) => p.providerId));
      await onSignedIn(result.user);
    } finally {
      pendingGoogleCredential.current = null;
      setPendingGoogleLink(null);
    }
  };

  const dismissGoogleLinkPrompt = () => {
    pendingGoogleCredential.current = null;
    setPendingGoogleLink(null);
  };

  const signup = async (name: string, email: string, password: string) => {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await firebaseUpdateProfile(credential.user, { displayName: name });
    await sendEmailVerification(credential.user);
    await onSignedIn(credential.user);
  };

  const logout = async () => {
    clearLegacyCache(); // the device copy of the legacy rows belongs to this sign-in
    await clearCsImportCache(); // and so does the device copy of the imported practice matches
    clearTeamLabelCache(); // and so do the remembered team labels
    clearSignInSyncMarker();
    await signOut(auth);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const changePassword = async (newPassword: string) => {
    if (!auth.currentUser) throw new Error("Not signed in.");
    await firebaseUpdatePassword(auth.currentUser, newPassword);
    // For a Google-only user this *adds* the password provider rather than
    // changing an existing one — refresh so Account Settings' "Set a
    // password" relabels to "Change password" without needing a reload.
    setLinkedProviders(auth.currentUser.providerData.map((p) => p.providerId));
  };

  const updateUserProfile = async (patch: Partial<Pick<UserDoc, "name" | "preferredName" | "themeId" | "colorMode" | "gradientIntensity" | "avatar" | "customThemes" | "fontId">>) => {
    if (!auth.currentUser) throw new Error("Not signed in.");
    // CS field names, merge write: unknown CS fields (encryptedUserData, ...) are never touched (D10).
    await setDoc(doc(db, "users", auth.currentUser.uid), { ...profilePatchToCsUser(patch, rawUserDoc.current ?? {}), ...rosterStamp() }, { merge: true });
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) throw new Error("Not signed in.");
    await sendEmailVerification(auth.currentUser);
  };

  const recheckOwnerAccess = async () => {
    const current = auth.currentUser;
    if (!current) return;
    // The cached ID token still says "unverified" until it's re-fetched, which would make the sync refuse again.
    await current.reload();
    await current.getIdToken(true);
    await onSignedIn(current);
  };

  const value: AuthContextValue = {
        user,
        profile,
        loading: !authLoaded || (!!user && !profileLoaded),
        firebaseReady: isFirebaseConfigured(),
        linkedProviders,
        login,
        loginWithGoogle,
        linkGoogle,
        signup,
        logout,
        resetPassword,
        changePassword,
        updateUserProfile,
        resendVerificationEmail,
        ownerPendingVerification,
        recheckOwnerAccess,
        pendingGoogleLink,
        completeGoogleLink,
        dismissGoogleLinkPrompt,
        demoUntil,
        signInWithDemoToken,
  };
  return (
    <RootAuthContext.Provider value={value}>
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </RootAuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
