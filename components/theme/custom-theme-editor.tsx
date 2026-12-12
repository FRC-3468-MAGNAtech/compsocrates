"use client";

import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeCard } from "@/components/theme/theme-card";
import { buildCustomTheme, customThemeSaveProblems } from "@/lib/custom-theme-build";
import { CUSTOM_NAME_MAX, CUSTOM_STOPS_MAX, CUSTOM_STOPS_MIN, type CustomShape, type CustomTheme } from "@/lib/custom-themes";
import type { ColorMode } from "@/lib/themes";
import { cn } from "@/lib/utils";

const MODES: { id: ColorMode; label: string }[] = [
  { id: "dark", label: "Dark mode" },
  { id: "light", label: "Light mode" },
];

const SHAPES: { id: CustomShape; label: string }[] = [
  { id: "linear", label: "Linear" },
  { id: "radial", label: "Radial" },
];

/**
 * T-006 step 3: the custom theme maker. Two to four colors per mode (dark and light are edited one at a time), linear or radial, an angle, a name, and a live
 * preview of both modes. A theme is saved only when the form is complete and the contrast check passes (lib/custom-theme-build.ts), shown here as it changes.
 */
export function CustomThemeEditor({
  initial,
  existing,
  onSave,
  onDelete,
  onCancel,
}: {
  initial: CustomTheme;
  /** The account's saved list (decides "new or edit" and the limit). */
  existing: CustomTheme[];
  onSave: (theme: CustomTheme) => Promise<void>;
  /** Only offered when `initial` is already saved. */
  onDelete?: (id: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<CustomTheme>(initial);
  const [tab, setTab] = useState<ColorMode>("dark");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = useId();
  const saved = existing.some((t) => t.id === initial.id);

  const problems = useMemo(() => customThemeSaveProblems(draft, existing), [draft, existing]);
  const preview = useMemo(() => buildCustomTheme(draft), [draft]);
  const stops = draft[tab];
  const setStops = (next: string[]) => setDraft((d) => ({ ...d, [tab]: next }));

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      console.error(failure, err);
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <div className="glass-card flex flex-col gap-4 p-4" data-testid="custom-theme-editor" role="group" aria-label={saved ? "Edit your theme" : "Make your own theme"}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${ids}-name`} className="text-sm font-semibold">
          Theme name
        </label>
        <Input
          id={`${ids}-name`}
          data-testid="custom-name"
          value={draft.name}
          maxLength={CUSTOM_NAME_MAX}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          className="max-w-xs"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <h4 id={`${ids}-shape`} className="text-sm font-semibold">
          Gradient shape
        </h4>
        <div role="group" aria-labelledby={`${ids}-shape`} className="glass-pill grid w-full max-w-xs grid-cols-2 gap-1 p-1">
          {SHAPES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              data-testid={`custom-shape-${id}`}
              aria-pressed={draft.shape === id}
              onClick={() => setDraft((d) => ({ ...d, shape: id }))}
              className={cn(
                "flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors",
                draft.shape === id ? "bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {draft.shape === "linear" && (
          <div className="flex items-center gap-3">
            <label htmlFor={`${ids}-angle`} className="text-sm">
              Angle
            </label>
            <input
              id={`${ids}-angle`}
              data-testid="custom-angle"
              type="range"
              min={0}
              max={359}
              value={draft.angle}
              onChange={(e) => setDraft((d) => ({ ...d, angle: Number(e.target.value) }))}
              className="h-11 w-48 accent-[var(--color-primary)]"
            />
            <span className="w-12 text-sm tabular-nums text-[var(--muted-foreground)]">{draft.angle}&deg;</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div role="group" aria-label="Colors for" className="glass-pill grid w-full max-w-xs grid-cols-2 gap-1 p-1">
          {MODES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              data-testid={`custom-tab-${id}`}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors",
                tab === id ? "bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" data-testid="custom-stops">
          {stops.map((color, i) => (
            <span key={i} className="flex items-center gap-1">
              <input
                type="color"
                data-testid={`custom-stop-${i}`}
                aria-label={`${MODES.find((m) => m.id === tab)?.label} color ${i + 1}`}
                value={color}
                onChange={(e) => setStops(stops.map((c, j) => (j === i ? e.target.value.toLowerCase() : c)))}
                className="h-11 w-11 cursor-pointer rounded-lg border border-[var(--glass-border)] bg-transparent p-0.5"
              />
              {stops.length > CUSTOM_STOPS_MIN && (
                <button
                  type="button"
                  data-testid={`custom-remove-stop-${i}`}
                  aria-label={`Remove color ${i + 1}`}
                  onClick={() => setStops(stops.filter((_, j) => j !== i))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </span>
          ))}
          {stops.length < CUSTOM_STOPS_MAX && (
            <Button size="sm" variant="glass" data-testid="custom-add-stop" onClick={() => setStops([...stops, stops[stops.length - 1]])}>
              <Plus className="h-4 w-4" aria-hidden /> Add color
            </Button>
          )}
        </div>
        <div>
          <Button
            size="sm"
            variant="ghost"
            data-testid="custom-copy-mode"
            onClick={() => setDraft((d) => (tab === "dark" ? { ...d, light: [...d.dark] } : { ...d, dark: [...d.light] }))}
          >
            Use these colors for {tab === "dark" ? "light" : "dark"} mode too
          </Button>
        </div>
        <p className="text-xs text-[var(--muted-foreground)]">
          {CUSTOM_STOPS_MIN} to {CUSTOM_STOPS_MAX} colors. Each mode has its own, and the app adjusts them so text stays readable.
        </p>
      </div>

      <div className="grid max-w-md grid-cols-2 gap-3" data-testid="custom-preview">
        {MODES.map(({ id, label }) => (
          <div key={id} className="flex flex-col gap-1">
            <ThemeCard theme={preview} mode={id} active={false} preview />
            <span className="text-center text-xs text-[var(--muted-foreground)]">{label}</span>
          </div>
        ))}
      </div>

      {problems.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-[var(--status-offline)]" role="alert" data-testid="custom-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && (
        <p className="text-sm text-[var(--status-offline)]" role="alert" data-testid="custom-error">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          data-testid="custom-save"
          disabled={busy || problems.length > 0}
          onClick={() =>
            run(async () => {
              await onSave({ ...draft, name: draft.name.trim() });
              setBusy(false);
            }, "Couldn't save the theme. Try again.")
          }
        >
          {saved ? "Save changes" : "Save theme"}
        </Button>
        <Button size="sm" variant="ghost" data-testid="custom-cancel" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        {saved && onDelete && !confirmDelete && (
          <Button size="sm" variant="ghost" data-testid="custom-delete" disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete theme
          </Button>
        )}
      </div>
      {saved && onDelete && confirmDelete && (
        <div role="alertdialog" aria-label="Delete this theme?" data-testid="custom-delete-confirm" className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Delete &ldquo;{initial.name}&rdquo;? If it is showing now, the default theme is used instead.</span>
          <Button size="sm" disabled={busy} data-testid="custom-delete-yes" onClick={() => run(() => onDelete(initial.id), "Couldn't delete the theme. Try again.")}>
            Delete
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmDelete(false)}>
            Keep it
          </Button>
        </div>
      )}
    </div>
  );
}
