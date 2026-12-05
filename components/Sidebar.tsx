"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar } from "@/components/ui";

const NAV = [
  { href: "/", label: "Dashboard", icon: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10" },
  { href: "/incidents", label: "Incidents", icon: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" },
  { href: "/alerts", label: "Alerts", icon: "M9.9 4.2a2.1 2.1 0 014.2 0M12 3v1m8 15H4l2-3v-5a6 6 0 1112 0v5l2 3zm-6 0a2 2 0 11-4 0" },
  { href: "/oncall", label: "On-Call", icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" },
  { href: "/notifications", label: "Notifications", icon: "M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.7V5a2 2 0 10-4 0v.3A6 6 0 006 11v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" },
  { href: "/postmortems", label: "Postmortems", icon: "M9 12h6m-6 4h6M9 8h6M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z" },
  { href: "/remediations", label: "Remediations", icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" },
  { href: "/runbooks", label: "Runbooks", icon: "M12 6.25c-2-1.5-4.5-2-8-2v13.5c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.25c-3.5 0-6 .5-8 2zm0 0v13.5" },
  { href: "/services", label: "Services", icon: "M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7M9 21V12h6v9" },
  { href: "/analytics", label: "Analytics", icon: "M9 19v-6m4 6V9m4 10V5M5 19h16" },
  { href: "/status", label: "Status Page", icon: "M13 10V3L4 14h7v7l9-11h-7z" },
  { href: "/team", label: "Team", icon: "M17 20h5v-2a3 3 0 00-5.4-1.8M17 20H7m10 0v-2a5 5 0 00-10 0v2m0 0H2v-2a3 3 0 015.4-1.8M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
  { href: "/settings", label: "Settings", adminOnly: true, icon: "M10.3 4.3a1.7 1.7 0 013.4 0 1.7 1.7 0 002.6 1.1 1.7 1.7 0 012.4 2.4 1.7 1.7 0 001 2.5 1.7 1.7 0 010 3.4 1.7 1.7 0 00-1 2.6 1.7 1.7 0 01-2.4 2.4 1.7 1.7 0 00-2.6 1 1.7 1.7 0 01-3.4 0 1.7 1.7 0 00-2.5-1 1.7 1.7 0 01-2.4-2.4 1.7 1.7 0 00-1.1-2.6 1.7 1.7 0 010-3.4 1.7 1.7 0 001.1-2.5 1.7 1.7 0 012.4-2.4 1.7 1.7 0 002.5-1.1z M15 12a3 3 0 11-6 0 3 3 0 016 0z" },
];

export default function Sidebar({ user }: { user: { name: string; role: string; avatarColor: string } }) {
  const pathname = usePathname();
  const router = useRouter();
  const canDeclare = user.role !== "observer";

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <aside className="w-56 shrink-0 border-r border-line bg-panel/60 flex flex-col h-screen sticky top-0">
      <div className="px-5 py-5 flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center shadow-lg shadow-indigo-500/30">
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M13 10V3L4 14h7v7l9-11h-7z" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
        </span>
        <span className="font-bold text-[17px] tracking-tight">Incidently</span>
      </div>

      {canDeclare && (
        <div className="px-3 pb-3">
          <Link href="/incidents/declare" className="btn btn-danger w-full justify-center pulse-live">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Declare Incident
          </Link>
        </div>
      )}

      <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto">
        {NAV.filter((item) => !item.adminOnly || user.role === "admin").map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                active ? "bg-accent/15 text-white font-medium" : "text-dim hover:text-ink hover:bg-elevated"
              }`}
            >
              <svg viewBox="0 0 24 24" className={`w-[18px] h-[18px] ${active ? "text-accent" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-3 py-3 border-t border-line flex items-center gap-2.5">
        <Link href="/profile" className="flex items-center gap-2.5 min-w-0 flex-1 rounded-lg px-2 py-1.5 hover:bg-elevated" title="Your profile">
          <Avatar name={user.name} color={user.avatarColor} size={28} />
          <span className="min-w-0">
            <span className="block text-sm font-medium truncate" data-testid="current-user">{user.name}</span>
            <span className="block text-[11px] text-dim capitalize">{user.role}</span>
          </span>
        </Link>
        <button onClick={signOut} className="text-dim hover:text-ink text-xs px-2 py-1.5 rounded-lg hover:bg-elevated" title="Sign out">
          Sign out
        </button>
      </div>
    </aside>
  );
}
