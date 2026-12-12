"use client";

import { useId, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Monitor, Moon, Pencil, Plus, Search, Sun, type LucideIcon } from "lucide-react";
import { useAppTheme } from "@/components/theme/theme-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FontPicker } from "@/components/theme/font-picker";
import { ThemeCard } from "@/components/theme/theme-card";
import { CustomThemeEditor } from "@/components/theme/custom-theme-editor";
import type { LeaveChoice, ThemeScope } from "@/lib/theme-scope";
import { themeGroups, type ColorModePreference } from "@/lib/themes";
import { GRADIENT_INTENSITIES, type GradientIntensity } from "@/lib/theme-gradient";
import { CUSTOM_THEME_LIMIT, blankCustomTheme, newCustomThemeId, type CustomTheme } from "@/lib/custom-themes";
import { buildCustomTheme } from "@/lib/custom-theme-build";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const MODES: { id: ColorModePreference; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

const MODE_LABEL: Record<ColorModePreference, string> = { light: "Light", dark: "Dark", system: "System" };

const INTENSITY_LABEL: Record<GradientIntensity, string> = { subtle: "Subtle", normal: "Normal", vivid: "Vivid" };

/** Settings > Appearance (P18): Light / Dark / System on top, then every theme, grouped, searchable, with a live preview of each. */
export function AppearancePanel() {
  const { themeId, setThemeId, colorMode, setColorMode, resolvedMode, modeLocked, gradientIntensity, setGradientIntensity } = useAppTheme();
  const [query, setQuery] = useState("");
  const lockedNoteId = useId();
  const searchId = useId();

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return themeGroups
      .map((g) => ({
        ...g,
        themes: q ? g.themes.filter((t) => `${t.name} ${t.tagline} ${g.label} ${g.kind}`.toLowerCase().includes(q)) : g.themes,
      }))
      .filter((g) => g.themes.length > 0);
  }, [query]);

  return (
    <div className="flex flex-col gap-6" data-testid="appearance-panel">
      <ThemeScopeSection />
      <section aria-labelledby={`${searchId}-mode`} className="flex flex-col gap-2">
        <h3 id={`${searchId}-mode`} className="text-sm font-semibold">
          Mode
        </h3>
        <div role="group" aria-labelledby={`${searchId}-mode`} aria-describedby={modeLocked ? lockedNoteId : undefined} className="glass-pill grid w-full max-w-md grid-cols-3 gap-1 p-1">
          {MODES.map(({ id, label, icon: Icon }) => {
            const active = colorMode === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`mode-option-${id}`}
                aria-pressed={active}
                disabled={modeLocked}
                onClick={() => setColorMode(id)}
                className={cn(
                  "relative flex h-10 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed",
                  active ? "text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                  modeLocked && "opacity-55"
                )}
              >
                {active && (
                  <motion.span layoutId="mode-pill" transition={spring} className="absolute inset-0 -z-10 rounded-full" style={{ background: "var(--theme-gradient)", boxShadow: "0 4px 18px -4px rgba(var(--glow), 0.6)" }} />
                )}
                <Icon className="h-4 w-4" /> {label}
              </button>
            );
          })}
        </div>
        <p id={lockedNoteId} className="text-xs text-[var(--muted-foreground)]">
          {modeLocked
            ? `Pride themes are one fixed look, so Light and Dark don't apply to them. Your choice (${MODE_LABEL[colorMode]}) is kept and comes back when you pick another theme.`
            : colorMode === "system"
              ? `Following your device: ${resolvedMode} right now.`
              : "Applies to every solid and gradient theme. Pride themes are fixed."}
        </p>
      </section>

      <section aria-labelledby={`${searchId}-intensity`} className="flex flex-col gap-2">
        <h3 id={`${searchId}-intensity`} className="text-sm font-semibold">
          Gradient intensity
        </h3>
        <div role="group" aria-labelledby={`${searchId}-intensity`} className="glass-pill grid w-full max-w-md grid-cols-3 gap-1 p-1">
          {GRADIENT_INTENSITIES.map((id) => {
            const active = gradientIntensity === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`intensity-option-${id}`}
                aria-pressed={active}
                onClick={() => setGradientIntensity(id)}
                className={cn(
                  "relative flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors",
                  active ? "text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                )}
              >
                {active && (
                  <motion.span layoutId="intensity-pill" transition={spring} className="absolute inset-0 -z-10 rounded-full" style={{ background: "var(--theme-gradient)", boxShadow: "0 4px 18px -4px rgba(var(--glow), 0.6)" }} />
                )}
                {INTENSITY_LABEL[id]}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-[var(--muted-foreground)]">How strongly the background gradient shows behind your panels. Applies to gradient and pride themes; solid themes have no gradient.</p>
      </section>

      <FontPicker />

      <YourThemes />

      <section className="flex flex-col gap-4" aria-label="Themes">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" aria-hidden />
          <Input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search themes" aria-label="Search themes" className="pl-10" />
        </div>

        {groups.length === 0 && <p className="text-sm text-[var(--muted-foreground)]">No theme matches &ldquo;{query}&rdquo;.</p>}

        {groups.map((group) => (
          <div key={group.kind} className="flex flex-col gap-3" data-testid={`theme-group-${group.kind}`}>
            <h3 className="text-sm font-semibold">
              {group.label} <span className="font-normal text-[var(--muted-foreground)]">· {group.themes.length}</span>
            </h3>
            {group.description && <p className="-mt-2 text-sm text-[var(--muted-foreground)]">{group.description}</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {group.themes.map((t) => (
                <ThemeCard key={t.id} theme={t} mode={resolvedMode} active={t.id === themeId} onSelect={() => setThemeId(t.id)} />
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

const SCOPES: { id: ThemeScope; label: string }[] = [
  { id: "account", label: "All my devices" },
  { id: "device", label: "This device only" },
];

const LEAVE_OPTIONS: { id: LeaveChoice | undefined; label: string }[] = [
  { id: undefined, label: "Ask me" },
  { id: "upload", label: "Upload this device's theme" },
  { id: "keep", label: "Keep my account's theme" },
];

/** Session G: "Theme applies to: All my devices / This device only". Signed-in only (there is no account to share with otherwise). */
function ThemeScopeSection() {
  const { scope, scopeAvailable, scopeNeedsChoice, setScope, leaveChoice, setLeaveChoice } = useAppTheme();
  const [asking, setAsking] = useState(false);
  const [dontAsk, setDontAsk] = useState(false);
  const labelId = useId();
  const leaveId = useId();
  if (!scopeAvailable) return null;

  const choose = (next: ThemeScope) => {
    if (next === scope) return;
    if (next === "account" && scopeNeedsChoice) {
      setAsking(true); // a different theme lives on this device: upload it, or keep the account's?
      return;
    }
    setScope(next);
  };
  const decide = (choice: "upload" | "keep") => {
    setAsking(false);
    setScope("account", choice, dontAsk);
    setDontAsk(false);
  };

  return (
    <section aria-labelledby={labelId} className="flex flex-col gap-2" data-testid="theme-scope">
      <h3 id={labelId} className="text-sm font-semibold">
        Theme applies to
      </h3>
      <div role="group" aria-labelledby={labelId} className="glass-pill grid w-full max-w-md grid-cols-2 gap-1 p-1">
        {SCOPES.map(({ id, label }) => {
          const active = scope === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`theme-scope-${id}`}
              aria-pressed={active}
              onClick={() => choose(id)}
              className={cn(
                "flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors",
                active ? "bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">
        {scope === "device"
          ? "This device uses its own theme. Your other devices keep using your account theme, which isn't changed."
          : "Your theme is saved to your account and used on every device you sign in on."}
      </p>
      {asking && (
        <div role="alertdialog" aria-label="Use this device's theme on all your devices?" data-testid="theme-scope-choice" className="glass-card flex flex-col gap-3 p-4">
          <p className="text-sm">This device has its own theme. Upload it to your account, or keep the theme your account already has? Your device theme is kept either way.</p>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} data-testid="theme-scope-dont-ask" className="h-4 w-4" />
            Don&apos;t ask me again (you can change this under &ldquo;When I switch back&rdquo; here)
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => decide("upload")} data-testid="theme-scope-upload">
              Upload this device&apos;s theme
            </Button>
            <Button size="sm" variant="glass" onClick={() => decide("keep")} data-testid="theme-scope-keep">
              Keep my account&apos;s theme
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5" data-testid="theme-scope-leave">
        <h4 id={leaveId} className="text-xs font-medium text-[var(--muted-foreground)]">
          When I switch back to All my devices
        </h4>
        <div role="group" aria-labelledby={leaveId} className="glass-pill grid w-full max-w-md grid-cols-3 gap-1 p-1">
          {LEAVE_OPTIONS.map(({ id, label }) => {
            const active = leaveChoice === id;
            return (
              <button
                key={label}
                type="button"
                data-testid={`theme-scope-leave-${id ?? "ask"}`}
                aria-pressed={active}
                onClick={() => setLeaveChoice(id)}
                className={cn(
                  "flex min-h-10 items-center justify-center rounded-full px-2 text-center text-xs font-medium transition-colors",
                  active ? "bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * T-006 step 3: "Your themes". The account's own gradient themes (up to five) as cards, with Edit on each and a maker for a new one. Signed-in only: the themes
 * are saved to the account (and kept on this device so the first paint is right), so with nobody signed in there is nowhere to keep them.
 */
function YourThemes() {
  const { themeId, setThemeId, resolvedMode, scopeAvailable, customThemes, saveCustomTheme, deleteCustomTheme } = useAppTheme();
  // The theme in the editor: a fresh one (`isNew`) or a saved one being edited. null = the editor is closed.
  const [editing, setEditing] = useState<CustomTheme | null>(null);
  const labelId = useId();
  const defs = useMemo(() => customThemes.map((t) => ({ t, def: buildCustomTheme(t) })), [customThemes]);
  if (!scopeAvailable) return null;

  const close = () => setEditing(null);
  const canAdd = customThemes.length < CUSTOM_THEME_LIMIT;

  return (
    <section aria-labelledby={labelId} className="flex flex-col gap-3" data-testid="your-themes">
      <h3 id={labelId} className="text-sm font-semibold">
        Your themes{" "}
        <span className="font-normal text-[var(--muted-foreground)]">
          · {customThemes.length} of {CUSTOM_THEME_LIMIT}
        </span>
      </h3>
      {defs.length === 0 && !editing && <p className="text-sm text-[var(--muted-foreground)]">Make your own gradient theme, with its own colors for dark and light mode. It is saved to your account.</p>}
      {defs.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {defs.map(({ t, def }) => (
            <div key={t.id} className="flex flex-col gap-1.5" data-testid="custom-theme-item">
              <ThemeCard theme={def} mode={resolvedMode} active={t.id === themeId} onSelect={() => setThemeId(t.id)} />
              <Button size="sm" variant="ghost" data-testid={`custom-edit-${t.id}`} onClick={() => setEditing(t)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
              </Button>
            </div>
          ))}
        </div>
      )}
      {editing ? (
        <CustomThemeEditor
          key={editing.id}
          initial={editing}
          existing={customThemes}
          onSave={async (theme) => {
            await saveCustomTheme(theme);
            setThemeId(theme.id);
            close();
          }}
          onDelete={async (id) => {
            await deleteCustomTheme(id);
            close();
          }}
          onCancel={close}
        />
      ) : (
        <div>
          <Button size="sm" variant="glass" data-testid="custom-new" disabled={!canAdd} onClick={() => setEditing(blankCustomTheme(newCustomThemeId(customThemes.map((t) => t.id))))}>
            <Plus className="h-4 w-4" aria-hidden /> Make a theme
          </Button>
          {!canAdd && <p className="mt-1 text-xs text-[var(--muted-foreground)]">You have {CUSTOM_THEME_LIMIT} themes. Edit one or delete one to make another.</p>}
        </div>
      )}
    </section>
  );
}
