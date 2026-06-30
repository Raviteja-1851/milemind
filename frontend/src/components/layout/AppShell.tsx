import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  Search,
  TrendingUp,
  BarChart3,
  Bell,
  Truck,
  Menu,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  soon?: boolean;
};

const navItems: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/find-load", label: "Find Load", icon: Search },
  { to: "/drivers", label: "Drivers", icon: Users },
  { to: "/markets", label: "Markets", icon: TrendingUp },
  { to: "/revenue", label: "Revenue", icon: BarChart3 },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex flex-col gap-1 p-3">
      {navItems.map((item) => {
        const active = pathname === item.to || pathname.startsWith(item.to + "/");
        const Icon = item.icon;
        const content = (
          <span
            className={cn(
              "flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <span className="flex items-center gap-3">
              <Icon className="size-4" />
              {item.label}
            </span>
            {item.soon ? (
              <Badge variant="outline" className="border-border/60 bg-transparent text-[10px] uppercase tracking-wide text-muted-foreground">
                Soon
              </Badge>
            ) : null}
          </span>
        );
        if (item.soon) {
          return (
            <button
              key={item.to}
              type="button"
              className="text-left opacity-70"
              onClick={() => onNavigate?.()}
            >
              {content}
            </button>
          );
        }
        return (
          <Link key={item.to} to={item.to as "/dashboard"} onClick={onNavigate}>
            {content}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <Link to="/dashboard" className="flex items-center gap-2 px-5 py-5">
      <div className="grid size-9 place-items-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/30">
        <Truck className="size-5" />
      </div>
      <div className="leading-tight">
        <div className="text-sm font-semibold text-foreground">MileMind</div>
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
          Fleet OS
        </div>
      </div>
    </Link>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <Brand />
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <NavList onNavigate={onNavigate} />
      </div>
      <div className="border-t border-border/60 p-3">
        <div className="flex items-center gap-3 rounded-lg p-2">
          <Avatar className="size-9">
            <AvatarFallback className="bg-secondary text-xs text-foreground">DS</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-medium text-foreground">Dispatch Ops</div>
            <div className="truncate text-xs text-muted-foreground">Pinewood Freight</div>
          </div>
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground">
            <Settings className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-border/60 bg-[var(--surface)] md:block">
        <SidebarBody />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/60 bg-[var(--surface)]/80 px-4 backdrop-blur md:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 border-r border-border/60 bg-[var(--surface)] p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="hidden sm:inline">Pinewood Freight · Live ops</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Badge className="gap-1.5 bg-success/15 text-[var(--success)] hover:bg-success/20">
              <span className="size-1.5 rounded-full bg-[var(--success)]" />
              Markets live
            </Badge>
            <Button variant="ghost" size="icon" className="relative">
              <Bell className="size-4" />
              <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--warning)]" />
            </Button>
          </div>
        </header>
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
