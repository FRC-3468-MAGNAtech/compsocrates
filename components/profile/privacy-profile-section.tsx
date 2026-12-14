"use client";

import { useId, useState } from "react";
import Link from "@/components/program/link";
import { Check, Globe, Lock, Save } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { plainAvatar } from "@/lib/avatar/model";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Shimmer } from "@/components/ui/shimmer";
import { useAuth } from "@/lib/auth";
import { AVATAR_ICON_GLYPHS } from "@/components/ui/avatar-icons";
import { customAvatarValue, DEFAULT_OWN_PICTURE, parseCustomAvatar, type CustomAvatar } from "@/lib/avatar/custom";
import { AVATAR_ICONS, AVATAR_PRESETS, BIO_MAX, DEFAULT_AVATAR, DISPLAY_NAME_MAX, PRONOUNS_MAX, type AvatarChoice, type ProfileVisibility } from "@/lib/profile/config";
import { isGoogleAvatarUrl, sanitizeBio, sanitizeDisplayName, sanitizePronouns, visibilityToSave, type ProfileDoc } from "@/lib/profile/model";
import { useProgram } from "@/lib/program/context";
import { useAdminsSeeAllProfiles } from "@/lib/profile/admins-see-all";
import { saveOwnProfile, useProfile, type ProfileEdit } from "@/lib/profile/service";
import { requestIdentitySync } from "@/lib/profile/identity-sync-client";
import { DEFAULT_PROFILE_VISIBILITY } from "@/lib/profile/config";
import { cn } from "@/lib/utils";

const sameAvatar = (a: AvatarChoice, b: AvatarChoice) => a.type === b.type && a.value === b.value;


/** T-262: pick a glyph and two colors. Native color inputs (keyboard and screen reader friendly, no library). */
/** T-382: the color buttons are filled circles (the browser's swatch fills the whole button). */
const SWATCH = "h-11 w-11 cursor-pointer appearance-none overflow-hidden rounded-full border border-[var(--glass-border)] bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0";
/** Where a new gradient ends: a darker orange, so the default star picture shows a visible gradient. */
const DEFAULT_GRADIENT_END = "#ea580c";

function OwnPictureEditor({ value, onChange }: { value: CustomAvatar; onChange: (next: CustomAvatar) => void }) {
  const ids = useId();
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--glass-border)] p-3" data-testid="own-picture-editor">
      <div className="flex flex-wrap gap-4">
        <label htmlFor={`${ids}-bg`} className="flex items-center gap-2 text-sm">
          <input id={`${ids}-bg`} type="color" value={value.background} onChange={(e) => onChange({ ...value, background: e.target.value })} className={SWATCH} />
          {value.background2 ? "Gradient from" : "Background"}
        </label>
        {value.background2 && (
          <label htmlFor={`${ids}-bg2`} className="flex items-center gap-2 text-sm">
            <input id={`${ids}-bg2`} type="color" value={value.background2} onChange={(e) => onChange({ ...value, background2: e.target.value })} className={SWATCH} />
            to
          </label>
        )}
        <label htmlFor={`${ids}-fg`} className="flex items-center gap-2 text-sm">
          <input id={`${ids}-fg`} type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} className={SWATCH} />
          Icon color
        </label>
        {/* T-381: a gradient background, like the presets */}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={!!value.background2} onChange={(e) => onChange({ ...value, background2: e.target.checked ? DEFAULT_GRADIENT_END : null })} className="h-4 w-4" data-testid="own-picture-gradient" />
          Gradient
        </label>
      </div>
      {value.background2 && <p className="text-xs text-[var(--muted-foreground)]">A gradient picture keeps colors a little rounded (4,096 shades), so a color may shift slightly when saved.</p>}
      <div role="radiogroup" aria-label="Icon" className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {AVATAR_ICONS.map((icon) => {
          const Glyph = AVATAR_ICON_GLYPHS[icon.id];
          const selected = value.icon === icon.id;
          return (
            <button
              key={icon.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={icon.label}
              title={icon.label}
              onClick={() => onChange({ ...value, icon: icon.id })}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)]",
                selected ? "border-[var(--color-primary)] bg-[var(--surface-solid)]" : "border-transparent hover:border-[var(--glass-border)]"
              )}
            >
              {Glyph && <Glyph className="h-5 w-5" aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Account Settings > Privacy and profile (P25): picture, display name, pronouns, bio and who can see the profile page. */
export function PrivacyProfileSection() {
  const { user, profile: me } = useAuth();
  const program = useProgram();
  const adminsSeeAll = useAdminsSeeAllProfiles();
  const state = useProfile(user?.uid ?? null, me?.teamId ?? null);
  // Held here, not in the form: a save changes the stored profile, which restarts the form (see the key below).
  const [justSaved, setJustSaved] = useState(false);

  if (!user || !me) return null;
  if (state.status === "loading") return <Shimmer className="h-96" />;
  if (state.status === "denied" || state.status === "error") {
    return (
      <GlassPanel className="text-sm text-[var(--muted-foreground)]">Couldn&apos;t load your profile settings. Check your connection and reload the page.</GlassPanel>
    );
  }
  // Re-keyed on the saved copy so the form restarts from what is stored (after a save, or a change on another device).
  const saved = state.profile;
  return (
    <ProfileEditorForm
      key={JSON.stringify([saved?.displayName ?? "", saved?.bio ?? "", saved?.pronouns ?? "", saved?.avatar ?? plainAvatar(me.avatar ?? DEFAULT_AVATAR)])}
      saved={saved}
      adminsSeeAll={adminsSeeAll}
      accountName={me.name}
      accountAvatar={me.avatar ?? null}
      googleUrl={user.photoURL && isGoogleAvatarUrl(user.photoURL) ? user.photoURL : null}
      justSaved={justSaved}
      onSave={async (edit) => {
        await saveOwnProfile({ uid: user.uid, teamId: me.teamId }, edit, program);
        // T-236: the profile's display name is the person's one name in both programs.
        void requestIdentitySync();
        setJustSaved(true);
      }}
      // FIX4: the visibility choice saves by itself, with the profile's stored text (never what is half-typed in the form).
      onSetVisibility={(visibility) =>
        saveOwnProfile(
          { uid: user.uid, teamId: me.teamId },
          {
            displayName: saved?.displayName ?? "",
            bio: saved?.bio ?? "",
            pronouns: saved?.pronouns ?? "",
            avatar: saved?.avatar ?? me.avatar ?? DEFAULT_AVATAR,
            visibility,
          },
          program
        )
      }
    />
  );
}

/**
 * The form itself, as plain props (the Settings section wires it to Firestore; the browser-test fixture to memory).
 * `saved` is what is stored (null before a first save); the form restarts from it, so the parent re-keys it on a change.
 */
export function ProfileEditorForm({
  saved,
  adminsSeeAll,
  accountName,
  accountAvatar,
  googleUrl,
  justSaved,
  onSave,
  onSetVisibility,
}: {
  saved: ProfileDoc | null;
  /** The owner's "admins see every profile on their team" switch; false hides the transparency line. null/undefined means on. */
  adminsSeeAll?: boolean | null;
  accountName: string;
  accountAvatar: AvatarChoice | null;
  /** The member's Google picture, when they signed in with Google. */
  googleUrl: string | null;
  /** The parent's "your last save went through" (it outlives the form's restart on a save). Hidden again as soon as something is edited. */
  justSaved: boolean;
  onSave: (edit: ProfileEdit) => Promise<void>;
  /** FIX4: called the moment a non-admin picks Public or Private (saved on its own, not with "Save profile"). Rejects when the write fails. */
  onSetVisibility: (visibility: ProfileVisibility) => Promise<void>;
}) {
  const ids = useId();

  const [displayName, setDisplayName] = useState(saved?.displayName ?? "");
  const [pronouns, setPronouns] = useState(saved?.pronouns ?? "");
  const [bio, setBio] = useState(saved?.bio ?? "");
  const [avatar, setAvatar] = useState<AvatarChoice>(saved?.avatar ?? accountAvatar ?? DEFAULT_AVATAR);
  const savedVisibility: ProfileVisibility = saved?.visibility ?? DEFAULT_PROFILE_VISIBILITY;
  const [visibility, setVisibility] = useState<ProfileVisibility>(savedVisibility);
  // Follow the stored value when it changes under us (another device, or the write landing), without restarting the form.
  const [seenSavedVisibility, setSeenSavedVisibility] = useState(savedVisibility);
  if (seenSavedVisibility !== savedVisibility) {
    setSeenSavedVisibility(savedVisibility);
    setVisibility(savedVisibility);
  }
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [visibilityStatus, setVisibilityStatus] = useState<"idle" | "saved" | "failed">("idle");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = (next: AvatarChoice) => setAvatar(next);
  // T-262: the person's own picture (icon, background, icon color). Starts from what they have saved, else DEFAULT_OWN_PICTURE (a black star).
  const ownPicture = avatar.type === "preset" ? parseCustomAvatar(avatar.value) : null;
  const [own, setOwn] = useState<CustomAvatar>(() => ownPicture ?? DEFAULT_OWN_PICTURE);

  const shownVisibility: ProfileVisibility = visibility;

  const dirty =
    sanitizeDisplayName(displayName) !== (saved?.displayName ?? "") ||
    sanitizePronouns(pronouns) !== (saved?.pronouns ?? "") ||
    sanitizeBio(bio) !== (saved?.bio ?? "") ||
    !sameAvatar(avatar, saved?.avatar ?? accountAvatar ?? DEFAULT_AVATAR);

  const chooseVisibility = async (next: ProfileVisibility) => {
    if (visibilityBusy || next === visibility) return;
    const previous = visibility;
    setVisibility(next);
    setVisibilityBusy(true);
    setVisibilityStatus("idle");
    try {
      await onSetVisibility(next);
      setVisibilityStatus("saved");
    } catch {
      setVisibility(previous);
      setVisibilityStatus("failed");
    } finally {
      setVisibilityBusy(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({
        displayName: sanitizeDisplayName(displayName),
        pronouns: sanitizePronouns(pronouns),
        bio: sanitizeBio(bio),
        avatar,
        visibility: visibilityToSave({ chosen: visibility }),
      });
    } catch {
      setError("Couldn't save your profile. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassPanel className="flex flex-col gap-8" data-testid="privacy-profile">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-[var(--muted-foreground)]">What your teammates see when they open your profile. It&apos;s only ever shown inside your team.</p>
        <Link href="/profile" className="text-sm underline underline-offset-2">
          See your profile
        </Link>
      </div>

      {/* Picture */}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Picture</legend>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={sanitizeDisplayName(displayName) || accountName} size="xl" avatar={avatar} />
          <div role="radiogroup" aria-label="Picture" className="flex flex-wrap gap-2" data-testid="avatar-picker">
            <AvatarTile label="Initials" selected={avatar.type === "initials"} onSelect={() => choose({ type: "initials", value: "" })}>
              <Avatar name={accountName} size="md" />
            </AvatarTile>
            {googleUrl && (
              <AvatarTile label="Google picture" selected={avatar.type === "google"} onSelect={() => choose({ type: "google", value: googleUrl })}>
                <Avatar name={accountName} size="md" avatar={{ type: "google", value: googleUrl }} />
              </AvatarTile>
            )}
            <AvatarTile label="Make your own" selected={ownPicture !== null} onSelect={() => choose({ type: "preset", value: customAvatarValue(own) ?? "" })}>
              <Avatar name={accountName} size="md" avatar={{ type: "preset", value: customAvatarValue(own) ?? "" }} />
            </AvatarTile>
          </div>
        </div>
        <div role="radiogroup" aria-label="Preset pictures" className="flex max-h-56 flex-wrap gap-2 overflow-y-auto rounded-xl border border-[var(--glass-border)] p-2" data-testid="avatar-presets">
          {AVATAR_PRESETS.map((p) => (
            <AvatarTile key={p.id} label={p.label} selected={avatar.type === "preset" && avatar.value === p.id} onSelect={() => choose({ type: "preset", value: p.id })}>
              <Avatar name={accountName} size="md" avatar={{ type: "preset", value: p.id }} />
            </AvatarTile>
          ))}
        </div>
        {ownPicture && (
          <OwnPictureEditor
            value={own}
            onChange={(next) => {
              setOwn(next);
              const value = customAvatarValue(next);
              if (value) choose({ type: "preset", value });
            }}
          />
        )}
        <p className="text-xs text-[var(--muted-foreground)]">
          Pick your initials{googleUrl ? ", your Google picture" : ""}, one of the presets, or make your own from any icon and your own colors.
        </p>
      </fieldset>

      {/* Text */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${ids}-name`}>Legal name</Label>
          <Input id={`${ids}-name`} value={displayName} maxLength={DISPLAY_NAME_MAX} placeholder={accountName} onChange={(e) => setDisplayName(e.target.value)} />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">Once saved, this is your legal name in both programs. Leave it empty to stay &ldquo;{accountName}&rdquo;. A preferred name is set under Profile above.</p>
        </div>
        <div>
          <Label htmlFor={`${ids}-pronouns`}>Pronouns (optional)</Label>
          <Input id={`${ids}-pronouns`} value={pronouns} maxLength={PRONOUNS_MAX} placeholder="e.g. she/her, they/them" onChange={(e) => setPronouns(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor={`${ids}-bio`}>Bio</Label>
          <Textarea id={`${ids}-bio`} value={bio} maxLength={BIO_MAX} rows={4} placeholder="A line or two about you and your scouting." onChange={(e) => setBio(e.target.value)} />
          <p className="mt-1 flex justify-between text-xs text-[var(--muted-foreground)]">
            <span>Plain text only; links and formatting aren&apos;t shown.</span>
            <span data-testid="bio-count" className="tabular-nums">
              {bio.length} / {BIO_MAX}
            </span>
          </p>
        </div>
      </div>

      {/* Visibility */}
      <fieldset className="flex flex-col gap-3" data-testid="visibility-group" aria-busy={visibilityBusy}>
        <legend className="mb-1 text-sm font-semibold">Who can see your profile</legend>
        <div role="radiogroup" aria-label="Who can see your profile" className="grid gap-3 sm:grid-cols-2">
          <VisibilityOption
            icon={Globe}
            title="Public to my team"
            body="Teammates can open your profile: bio, pronouns, accuracy, practice, events and achievements."
            selected={shownVisibility === "public"}
            disabled={visibilityBusy}
            onSelect={() => void chooseVisibility("public")}
            testId="visibility-public"
          />
          <VisibilityOption
            icon={Lock}
            title="Private"
            body={`${adminsSeeAll !== false ? "Teammates who aren't admins see" : "Teammates see"} only your picture, name and role, and “This profile is private”.`}
            selected={shownVisibility === "private"}
            disabled={visibilityBusy}
            onSelect={() => void chooseVisibility("private")}
            testId="visibility-private"
          />
        </div>
        {adminsSeeAll !== false && (
          <p data-testid="admin-visibility-note" className="glass-card px-4 py-3 text-sm text-[var(--muted-foreground)]">
            Team admins can always see profiles on their team, whichever you choose.
          </p>
        )}
        <p className="text-xs text-[var(--muted-foreground)]">This saves as soon as you pick it. You can always see your own profile, whichever you choose.</p>
        {visibilityStatus === "saved" && (
          <span role="status" data-testid="visibility-saved" className="flex items-center gap-1.5 text-sm text-emerald-400">
            <Check className="h-4 w-4" /> {visibility === "private" ? "Your profile is now private." : "Your profile is now public to your team."}
          </span>
        )}
        {visibilityStatus === "failed" && (
          <span role="alert" data-testid="visibility-error" className="text-sm text-red-400">
            Couldn&apos;t change who can see your profile. Check your connection and try again. If it keeps happening, ask an admin to check that the latest security rules are deployed.
          </span>
        )}
        <div className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]" data-testid="privacy-limits">
          <p className="font-medium text-[var(--foreground)]">What private does and doesn&apos;t do</p>
          <p>
            Private hides your profile page and the text on it (display name, bio, pronouns) from teammates{adminsSeeAll !== false ? " who aren't admins" : ""}. It doesn&apos;t hide the scouting your team already shares: your
            entries, practice sessions, accuracy and rank still appear in Analytics, Scout Accuracy, Scout Status and the leaderboards, and the People page still lists you.
            {adminsSeeAll !== false ? " Admins can always see your profile and" : " Admins"} can clear a bio or pronouns that break your team&apos;s rules (they can&apos;t write for you).
          </p>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={!dirty || saving} className="gap-2" data-testid="save-profile">
          <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save profile"}
        </Button>
        {justSaved && !dirty && (
          <span role="status" data-testid="profile-saved" className="flex items-center gap-1.5 text-sm text-emerald-400">
            <Check className="h-4 w-4" /> Saved
          </span>
        )}
        {error && (
          <span role="alert" data-testid="profile-save-error" className="text-sm text-red-400">
            {error}
          </span>
        )}
      </div>
    </GlassPanel>
  );
}

function AvatarTile({ label, selected, onSelect, children }: { label: string; selected: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn("rounded-full p-1 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)]", selected ? "ring-2 ring-[var(--color-primary)]" : "ring-1 ring-transparent hover:ring-[var(--glass-border)]")}
    >
      {children}
    </button>
  );
}

function VisibilityOption({
  icon: Icon,
  title,
  body,
  selected,
  disabled,
  onSelect,
  testId,
}: {
  icon: typeof Globe;
  title: string;
  body: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      data-testid={testId}
      className={cn(
        "glass-card flex flex-col gap-1.5 p-4 text-left outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)] disabled:cursor-not-allowed",
        selected ? "bg-white/[0.08] ring-2 ring-[var(--color-primary)]" : "ring-1 ring-transparent",
        disabled && !selected && "opacity-50"
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4" aria-hidden /> {title}
        {selected && (
          <span data-testid={`${testId}-selected`} className="ml-auto flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-2 py-0.5 text-xs font-semibold text-[var(--color-primary-foreground)]">
            <Check className="h-3 w-3" aria-hidden /> Selected
          </span>
        )}
      </span>
      <span className="text-xs text-[var(--muted-foreground)]">{body}</span>
    </button>
  );
}
