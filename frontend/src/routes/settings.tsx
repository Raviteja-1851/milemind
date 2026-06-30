import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Building2, Truck, Bell, Save, Check } from "lucide-react";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { SettingsBundle } from "@/lib/api/types";

const settingsQ = () => queryOptions({ queryKey: ["settings"], queryFn: () => api.getSettings() });

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings · MileMind" },
      { name: "description", content: "Configure company profile, fleet defaults, notification preferences, and API access for MileMind." },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(settingsQ());
  },
  component: SettingsPage,
});

function SettingsPage() {
  const { data: settings } = useSuspenseQuery(settingsQ());
  return (
    <AppShell>
      <PageHeader
        title="Settings"
        description="Manage your company profile, fleet defaults, and alert preferences."
      />
      <div className="space-y-6 p-4 md:p-8">
        <CompanySection initial={settings.company} />
        <FleetSection initial={settings.fleet} />
        <NotificationSection initial={settings.notifications} />
      </div>
    </AppShell>
  );
}

function SectionShell({
  title,
  description,
  icon,
  children,
  onSave,
  saving,
  saved,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  children: ReactNode;
  onSave: () => void;
  saving: boolean;
  saved: boolean;
}) {
  return (
    <Card className="border-border/60 bg-card p-0 shadow-none">
      <div className="flex items-start gap-4 border-b border-border/60 px-6 py-5">
        <div className="grid size-10 place-items-center rounded-lg bg-[#F97316]/15 text-[#F97316] ring-1 ring-[#F97316]/30">
          {icon}
        </div>
        <div className="flex-1">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="space-y-5 px-6 py-6">{children}</div>
      <div className="flex items-center justify-end gap-3 border-t border-border/60 bg-[#0D1526]/40 px-6 py-4">
        {saved ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-[#10B981]">
            <Check className="size-3.5" /> Saved
          </span>
        ) : null}
        <Button
          onClick={onSave}
          disabled={saving}
          className={cn("gap-2 bg-[#F97316] text-white hover:bg-[#F97316]/90", saving && "opacity-70")}
        >
          <Save className="size-4" />
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </Card>
  );
}

function useSaveState<K extends keyof SettingsBundle>(section: K) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = async (value: SettingsBundle[K]) => {
    setSaving(true);
    setSaved(false);
    await api.saveSettings(section, value);
    setSaving(false);
    setSaved(true);
    qc.invalidateQueries({ queryKey: ["settings"] });
    setTimeout(() => setSaved(false), 2000);
  };
  return { save, saving, saved };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 md:grid-cols-[180px_1fr] md:items-center md:gap-6">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      <div>{children}</div>
    </div>
  );
}

function CompanySection({ initial }: { initial: SettingsBundle["company"] }) {
  const [v, setV] = useState(initial);
  const { save, saving, saved } = useSaveState("company");
  const upd = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));
  return (
    <SectionShell
      title="Company profile"
      description="Used on rate confirmations, settlements, and broker correspondence."
      icon={<Building2 className="size-5" />}
      onSave={() => save(v)}
      saving={saving}
      saved={saved}
    >
      <Field label="Company name"><Input value={v.name} onChange={(e) => upd("name", e.target.value)} /></Field>
      <Field label="MC number"><Input value={v.mcNumber} onChange={(e) => upd("mcNumber", e.target.value)} /></Field>
      <Field label="DOT number"><Input value={v.dotNumber} onChange={(e) => upd("dotNumber", e.target.value)} /></Field>
      <Field label="Dispatch email"><Input type="email" value={v.email} onChange={(e) => upd("email", e.target.value)} /></Field>
      <Field label="Phone"><Input value={v.phone} onChange={(e) => upd("phone", e.target.value)} /></Field>
      <Field label="Address"><Input value={v.address} onChange={(e) => upd("address", e.target.value)} /></Field>
    </SectionShell>
  );
}

function FleetSection({ initial }: { initial: SettingsBundle["fleet"] }) {
  const [v, setV] = useState(initial);
  const { save, saving, saved } = useSaveState("fleet");
  return (
    <SectionShell
      title="Fleet defaults"
      description="Equipment and HOS preferences applied to new loads and driver assignments."
      icon={<Truck className="size-5" />}
      onSave={() => save(v)}
      saving={saving}
      saved={saved}
    >
      <Field label="Default equipment">
        <Select value={v.defaultEquipment} onValueChange={(val) => setV({ ...v, defaultEquipment: val as typeof v.defaultEquipment })}>
          <SelectTrigger className="md:w-72"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="Dry Van">Dry Van</SelectItem>
            <SelectItem value="Reefer">Reefer</SelectItem>
            <SelectItem value="Flatbed">Flatbed</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="HOS cycle">
        <Select value={v.hosCycle} onValueChange={(val) => setV({ ...v, hosCycle: val as typeof v.hosCycle })}>
          <SelectTrigger className="md:w-72"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="70/8">70 hours / 8 days</SelectItem>
            <SelectItem value="60/7">60 hours / 7 days</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Max driving hours/day">
        <Input type="number" min={1} max={14} value={v.maxDrivingHours} onChange={(e) => setV({ ...v, maxDrivingHours: Number(e.target.value) })} className="md:w-72" />
      </Field>
      <Field label="Minimum $/mile">
        <Input type="number" step="0.05" value={v.minRpm} onChange={(e) => setV({ ...v, minRpm: Number(e.target.value) })} className="md:w-72" />
      </Field>
    </SectionShell>
  );
}

function NotificationSection({ initial }: { initial: SettingsBundle["notifications"] }) {
  const [v, setV] = useState(initial);
  const { save, saving, saved } = useSaveState("notifications");
  const Row = ({ k, label, desc }: { k: keyof typeof v; label: string; desc: string }) => (
    <div className="flex items-center justify-between rounded-lg border border-border/60 bg-[#0D1526]/40 px-4 py-3">
      <div>
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
      <Switch checked={v[k]} onCheckedChange={(c) => setV({ ...v, [k]: c })} />
    </div>
  );
  return (
    <SectionShell
      title="Notification preferences"
      description="Channels and alerts MileMind will use to reach you and your drivers."
      icon={<Bell className="size-5" />}
      onSave={() => save(v)}
      saving={saving}
      saved={saved}
    >
      <Row k="smsEnabled"   label="SMS notifications"     desc="Send load assignments and reminders to drivers via SMS." />
      <Row k="emailEnabled" label="Email notifications"   desc="Daily ops digest and settlement reports to dispatch." />
      <Row k="pushEnabled"  label="Push notifications"    desc="Real-time alerts in the dispatcher mobile app." />
      <Row k="hosAlerts"    label="HOS warnings"          desc="Notify when a driver has under 4 hours remaining." />
      <Row k="rateAlerts"   label="Lane rate alerts"      desc="Ping when a watched lane moves more than 5% WoW." />
    </SectionShell>
  );
}
