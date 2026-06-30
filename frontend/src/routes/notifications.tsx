import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Check, CheckCheck, Clock, AlertCircle } from "lucide-react";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MessageStatus, MessageType } from "@/lib/api/types";

const messagesQ = () => queryOptions({ queryKey: ["messages"], queryFn: () => api.getDriverMessages() });

export const Route = createFileRoute("/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications · MileMind" },
      { name: "description", content: "Driver SMS notifications: assignments, reminders, confirmations and lane updates." },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(messagesQ());
  },
  component: NotificationsPage,
});

type Filter = "all" | MessageType;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "assignment", label: "Assignment" },
  { id: "reminder", label: "Reminder" },
  { id: "confirmation", label: "Confirmation" },
  { id: "update", label: "Update" },
];

const TYPE_PILL: Record<MessageType, string> = {
  assignment:   "bg-[#F97316]/15 text-[#F97316] ring-1 ring-[#F97316]/30",
  reminder:     "bg-[#F59E0B]/15 text-[#F59E0B] ring-1 ring-[#F59E0B]/30",
  confirmation: "bg-[#10B981]/15 text-[#10B981] ring-1 ring-[#10B981]/30",
  update:       "bg-[#3B82F6]/15 text-[#3B82F6] ring-1 ring-[#3B82F6]/30",
};

const TYPE_ACCENT: Record<MessageType, string> = {
  assignment: "bg-[#F97316]",
  reminder: "bg-[#F59E0B]",
  confirmation: "bg-[#10B981]",
  update: "bg-[#3B82F6]",
};

function fmtRelative(at: number) {
  const diff = Date.now() - at;
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function NotificationsPage() {
  const { data: messages } = useSuspenseQuery(messagesQ());
  const [filter, setFilter] = useState<Filter>("all");

  const counts = messages.reduce<Record<string, number>>((acc, m) => {
    acc[m.type] = (acc[m.type] ?? 0) + 1;
    acc.all = (acc.all ?? 0) + 1;
    return acc;
  }, {});

  const visible = filter === "all" ? messages : messages.filter((m) => m.type === filter);

  return (
    <AppShell>
      <PageHeader
        title="Driver notifications"
        description="SMS and in-app messages sent to drivers across active loads."
      />

      <div className="space-y-6 p-4 md:p-8">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors",
                filter === f.id
                  ? "border-[#F97316] bg-[#F97316]/10 text-[#F97316]"
                  : "border-border/60 bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
              <span className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                filter === f.id ? "bg-[#F97316]/20 text-[#F97316]" : "bg-secondary text-muted-foreground",
              )}>
                {counts[f.id] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {visible.map((m) => (
            <Card key={m.id} className="relative overflow-hidden border-border/60 bg-card p-0 shadow-none">
              <div className={cn("absolute inset-y-0 left-0 w-1", TYPE_ACCENT[m.type])} />
              <div className="flex items-start gap-4 pl-5 pr-4 py-4">
                <Avatar className="size-10 shrink-0">
                  <AvatarFallback className="bg-secondary text-xs text-foreground">{m.driverInitials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{m.driverName}</span>
                    <span className="font-mono text-xs text-muted-foreground">· {m.loadId}</span>
                    <Badge className={cn("border-0 text-[10px] font-semibold uppercase tracking-wide", TYPE_PILL[m.type])}>
                      {m.type}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{m.message}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
                  <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="size-3" />
                    {fmtRelative(m.at)}
                  </span>
                  <StatusBadge status={m.status} />
                </div>
              </div>
            </Card>
          ))}
          {visible.length === 0 ? (
            <Card className="border-border/60 bg-card p-10 text-center text-sm text-muted-foreground shadow-none">
              No notifications in this category.
            </Card>
          ) : null}
        </div>

        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="text-muted-foreground">Mark all as read</Button>
        </div>
      </div>
    </AppShell>
  );
}

function StatusBadge({ status }: { status: MessageStatus }) {
  const cls = {
    sent: "text-muted-foreground",
    delivered: "text-[#3B82F6]",
    read: "text-[#10B981]",
    failed: "text-[#EF4444]",
  }[status];
  const Icon = status === "failed" ? AlertCircle : status === "read" ? CheckCheck : Check;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium capitalize", cls)}>
      <Icon className="size-3" />
      {status}
    </span>
  );
}
