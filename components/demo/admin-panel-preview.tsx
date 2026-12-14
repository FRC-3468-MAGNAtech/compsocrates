"use client";

import { ShieldAlert } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TAB_HINTS, TAB_LABELS } from "@/components/admin/admin-tabs-view";
import { resolveAdminTabs } from "@/lib/admin/tabs";
import { useProgramConfig } from "@/lib/program/context";
import { RESTRICTED_PAGES } from "@/lib/page-access/pages";
import { getRole, type RoleId } from "@/lib/roles";
import { cn } from "@/lib/utils";

// The Admin Panel as the presentation shows it (owner, 2026-12-14): the real tab list and the real Page Access defaults, with made-up people. It reads nothing
// and writes nothing, and every control is off, so the Demo account (never an admin) can show it without seeing or touching the team's real admin data.

const SAMPLE_MEMBERS: { name: string; role: RoleId; extra?: RoleId; admin: boolean; forms: number; lastActive: string }[] = [
  { name: "Alex Rivera", role: "team-coach", admin: true, forms: 12, lastActive: "Today" },
  { name: "Jordan Lee", role: "lead-scout", extra: "pit-scout", admin: true, forms: 64, lastActive: "Today" },
  { name: "Sam Patel", role: "match-scout", admin: false, forms: 58, lastActive: "Today" },
  { name: "Taylor Kim", role: "match-scout", admin: false, forms: 47, lastActive: "Yesterday" },
  { name: "Morgan Chen", role: "lead-strategist", admin: false, forms: 21, lastActive: "2 days ago" },
  { name: "Casey Brooks", role: "drive-team", admin: false, forms: 9, lastActive: "3 days ago" },
];

const SAMPLE_AUDIT: { when: string; who: string; what: string }[] = [
  { when: "10:42 AM", who: "Jordan Lee", what: "Published the Qualification match assignments" },
  { when: "10:15 AM", who: "Alex Rivera", what: "Gave Morgan Chen access to Scout Accuracy" },
  { when: "9:58 AM", who: "Jordan Lee", what: "Rescored the event after a schedule change" },
  { when: "Yesterday", who: "Alex Rivera", what: "Closed submissions for last season's forms" },
  { when: "Yesterday", who: "Jordan Lee", what: "Excluded a duplicate Match Scout entry" },
];

const SAMPLE_SWITCHES: { label: string; hint: string; on: boolean }[] = [
  { label: "Accept new members", hint: "People with the team code can join.", on: true },
  { label: "Match Scout Form open", hint: "Scouts can submit at the current event.", on: true },
  { label: "Last season's forms open", hint: "Old forms stay readable but take no new entries.", on: false },
];

function RoleChip({ id }: { id: RoleId }) {
  const role = getRole(id);
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-[10px] font-medium", role.className)}>{role.label}</span>;
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <GlassPanel className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-xs text-[var(--muted-foreground)]">{hint}</p>
      </div>
      {children}
    </GlassPanel>
  );
}

export function AdminPanelPreview() {
  // The tabs a team admin of this program has (not the platform owner's).
  const tabs = resolveAdminTabs(useProgramConfig().admin, { isPlatformOwner: false, canManageForms: true });
  return (
    <div className="flex flex-col gap-6" data-testid="admin-panel-preview">
      <GlassPanel
        strong
        className="flex flex-wrap items-center gap-3 border-red-400/30"
        style={{ boxShadow: "0 0 0 1px rgba(239,68,68,0.25), 0 12px 32px -12px rgba(239,68,68,0.35)" }}
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/15">
          <ShieldAlert className="h-5 w-5 text-red-300" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">Admin Panel</h1>
          <p className="text-sm text-[var(--muted-foreground)]">What a team admin sees. The people and numbers on this page are sample data, and nothing here can be changed.</p>
        </div>
        <Badge variant="warning" className="shrink-0">Sample data</Badge>
      </GlassPanel>

      <section aria-label="Admin Panel pages" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tabs.map((t) => (
          <GlassPanel key={t} className="flex h-full min-h-11 flex-col justify-center">
            <div className="font-semibold">{TAB_LABELS[t]}</div>
            <p className="text-xs text-[var(--muted-foreground)]">{TAB_HINTS[t]}</p>
          </GlassPanel>
        ))}
      </section>

      <Section title="Members" hint="Roles decide which pages and forms each person gets. Admins manage the team.">
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Roles</TH>
                <TH>Admin</TH>
                <TH className="text-right">Forms this event</TH>
                <TH>Last active</TH>
              </TR>
            </THead>
            <TBody>
              {SAMPLE_MEMBERS.map((m) => (
                <TR key={m.name}>
                  <TD className="font-medium">{m.name}</TD>
                  <TD>
                    <span className="flex flex-wrap gap-1">
                      <RoleChip id={m.role} />
                      {m.extra && <RoleChip id={m.extra} />}
                    </span>
                  </TD>
                  <TD>{m.admin ? <Badge variant="danger">Admin</Badge> : <span className="text-[var(--muted-foreground)]">-</span>}</TD>
                  <TD className="text-right tabular-nums">{m.forms}</TD>
                  <TD className="text-[var(--muted-foreground)]">{m.lastActive}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </Section>

      <Section title="Page Access" hint="Who can open each restricted page until an admin changes it. These are the site's real defaults.">
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Page</TH>
                <TH>Roles</TH>
              </TR>
            </THead>
            <TBody>
              {RESTRICTED_PAGES.map((p) => (
                <TR key={p.id}>
                  <TD className="font-medium">{p.title}</TD>
                  <TD>
                    <span className="flex flex-wrap gap-1">
                      {p.defaultRoles.map((r) => (
                        <RoleChip key={r} id={r} />
                      ))}
                    </span>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title="Switches" hint="Turn team-wide features on and off.">
          <ul className="flex flex-col gap-3">
            {SAMPLE_SWITCHES.map((s) => (
              <li key={s.label} className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium">{s.label}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">{s.hint}</div>
                </div>
                <Switch checked={s.on} disabled aria-label={s.label} />
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Audit Log" hint="Who changed what, and when.">
          <ul className="flex flex-col gap-2">
            {SAMPLE_AUDIT.map((a, i) => (
              <li key={i} className="flex flex-col gap-0.5 rounded-xl bg-white/4 px-3 py-2">
                <span className="text-sm">{a.what}</span>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {a.who} · {a.when}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
