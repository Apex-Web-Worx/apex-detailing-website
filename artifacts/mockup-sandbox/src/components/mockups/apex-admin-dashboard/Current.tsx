import "./_group.css";
import {
  CalendarClock,
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Square,
  Star,
  Users,
} from "lucide-react";

type Booking = {
  id: number;
  time: string;
  date: string;
  customer: string;
  vehicle: string;
  service: string;
  status: "confirmed" | "in_progress" | "ready_for_pickup" | "completed";
  duration: string;
};

const bookings: Booking[] = [
  { id: 1, time: "08:30", date: "2026-11-06", customer: "Sarah Chen", vehicle: "2022 BMW M4", service: "Full Detail + Interior", status: "confirmed", duration: "4 hr" },
  { id: 2, time: "10:30", date: "2026-11-06", customer: "Marcus Lee", vehicle: "2021 Ford F-150", service: "Ceramic Coating", status: "in_progress", duration: "6 hr" },
  { id: 3, time: "13:00", date: "2026-11-06", customer: "Olivia Martinez", vehicle: "2024 Lexus RX 350", service: "Interior Detail", status: "confirmed", duration: "2 hr" },
  { id: 4, time: "09:00", date: "2026-11-05", customer: "Daniel Brooks", vehicle: "2023 Porsche 911", service: "Paint Correction", status: "ready_for_pickup", duration: "5 hr" },
  { id: 5, time: "11:00", date: "2026-11-07", customer: "Emily Wilson", vehicle: "2022 Mercedes-Benz GLE", service: "Full Detail", status: "confirmed", duration: "4 hr" },
  { id: 6, time: "14:00", date: "2026-11-09", customer: "James Patel", vehicle: "2020 Tesla Model 3", service: "Ceramic Coating", status: "confirmed", duration: "6 hr" },
];

const navItems = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Appointments", icon: CalendarClock },
  { label: "Calendar", icon: CalendarDays },
  { label: "Customers", icon: Users },
  { label: "Services", icon: Clock },
  { label: "Reviews", icon: Star },
  { label: "Settings", icon: Settings },
];

const statusStyles = {
  confirmed: "bg-[#FF2AD4]/15 text-[#FF2AD4] border-[#FF2AD4]/30",
  in_progress: "bg-[#23B9FF]/15 text-[#23B9FF] border-[#23B9FF]/30",
  ready_for_pickup: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  completed: "bg-white/5 text-gray-400 border-white/10",
};

const statusLabels = {
  confirmed: "CONFIRMED",
  in_progress: "DETAILING",
  ready_for_pickup: "READY FOR PICKUP",
  completed: "COMPLETED",
};

function AdminCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-white/10 bg-[#111111] transition duration-200 ${className}`}>{children}</section>;
}

function GhostButton({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-2 min-h-11 h-11 px-4 rounded-xl border border-white/10 bg-transparent text-sm font-medium text-white transition duration-200 hover:bg-white/5 hover:border-white/20 touch-manipulation ${className}`}>
      {children}
    </button>
  );
}

function AppointmentRow({ booking }: { booking: Booking }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#111111] px-3 py-3 md:px-4 hover:bg-[#161616] transition duration-200 overflow-visible">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
        <button type="button" className="flex items-start md:items-center gap-3 min-w-0 flex-1 text-left touch-manipulation">
          <div className="shrink-0">
            <p className="text-sm font-bold text-white tabular-nums leading-none">{formatTime(booking.time)}</p>
            <div className="mt-1.5 hidden md:block"><StatusBadge status={booking.status} /></div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 md:hidden"><StatusBadge status={booking.status} /></div>
            <p className="font-semibold text-white leading-snug truncate">{booking.service}</p>
            <p className="mt-0.5 text-sm text-[#9CA3AF] truncate">{booking.customer} · {booking.vehicle}</p>
            <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">{formatDate(booking.date)} · {booking.duration}</p>
          </div>
        </button>
        <div className="flex w-full md:w-auto flex-row items-center gap-1.5 shrink-0">
          {booking.status === "confirmed" && (
            <button type="button" className="min-h-11 h-11 px-3 rounded-xl bg-[#FF2AD4] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#ff4adc] touch-manipulation whitespace-nowrap flex-1 md:flex-none">
              <Play className="w-3.5 h-3.5" /> Start detailing
            </button>
          )}
          {booking.status === "in_progress" && (
            <button type="button" className="min-h-11 h-11 px-3 rounded-xl border border-white/15 bg-white/5 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/10 touch-manipulation whitespace-nowrap flex-1 md:flex-none">
              <Square className="w-3.5 h-3.5" /> Stop timer
            </button>
          )}
          <a href={`tel:${booking.id}`} className="w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center text-[#23B9FF] hover:bg-white/5 touch-manipulation shrink-0" aria-label={`Call ${booking.customer}`}>
            <Phone className="w-4 h-4" />
          </a>
          <button type="button" className="w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center hover:bg-white/5 touch-manipulation" aria-label="More actions">
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: Booking["status"] }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.06em] whitespace-nowrap ${statusStyles[status]}`}>
      <span className="sm:hidden">{status === "in_progress" ? "DETAILING" : status === "ready_for_pickup" ? "READY" : statusLabels[status]}</span>
      <span className="hidden sm:inline">{statusLabels[status]}</span>
    </span>
  );
}

function formatTime(time: string) {
  const [hourText, minutes] = time.split(":");
  const hour = Number(hourText);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "AM" : "PM"}`;
}

function formatDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(year, month - 1, day));
}

function MonthCalendar() {
  const days = Array.from({ length: 35 }, (_, index) => {
    const day = index + 1;
    return day <= 30 ? day : null;
  });
  const appointmentDays = new Set([5, 6, 7, 9, 11, 13, 16, 18, 20, 23, 25, 27, 30]);
  const blockedDays = new Set([11, 26]);
  const personalDays = new Set([10, 17, 24]);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111111] p-3 md:p-4 h-full">
      <div className="flex items-center gap-2 mb-3">
        <h3 className="font-bold text-white mr-auto">November 2026</h3>
        <GhostButton className="h-8 px-3 text-xs">Today</GhostButton>
        <button type="button" className="w-9 h-9 rounded-lg border border-white/10 hover:bg-white/5 touch-manipulation" aria-label="Previous month"><ChevronLeft className="w-4 h-4 mx-auto" /></button>
        <button type="button" className="w-9 h-9 rounded-lg border border-white/10 hover:bg-white/5 touch-manipulation" aria-label="Next month"><ChevronRight className="w-4 h-4 mx-auto" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 mb-1">
        {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => (
          <div key={day} className="text-[10px] font-bold tracking-wider text-[#9CA3AF] text-center py-1">
            <span className="md:hidden">{day.slice(0, 1)}</span><span className="hidden md:inline">{day}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((day, index) => day ? (
          <button key={day} type="button" className={`min-h-10 md:min-h-12 rounded-lg p-1 text-center border transition duration-150 touch-manipulation ${day === 6 ? "border-[#FF2AD4]/50 bg-[#FF2AD4]/10" : "border-transparent hover:bg-white/5"} ${blockedDays.has(day) && day !== 6 ? "bg-[#8A52FF]/10" : ""}`}>
            <span className={`text-xs font-semibold inline-flex w-6 h-6 items-center justify-center rounded-full mx-auto ${day === 6 ? "bg-[#FF2AD4] text-white" : "text-white"}`}>{day}</span>
            <span className="mt-0.5 flex flex-wrap justify-center gap-0.5 min-h-1.5">
              {blockedDays.has(day) && <i className="w-1.5 h-1.5 rounded-full bg-[#8A52FF]" />}
              {appointmentDays.has(day) && <i className="w-1.5 h-1.5 rounded-full bg-[#FF2AD4]" />}
              {personalDays.has(day) && <i className="w-1.5 h-1.5 rounded-full bg-[#23B9FF]" />}
            </span>
          </button>
        ) : <div key={`empty-${index}`} className="min-h-10 md:min-h-12" />)}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3 text-[11px] text-[#9CA3AF]">
        <Legend color="bg-[#FF2AD4]" label="Appointment" />
        <Legend color="bg-[#23B9FF]" label="Personal" />
        <Legend color="bg-[#8A52FF]" label="Blocked" />
      </div>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${color}`} />{label}</span>;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <a href="#" className="block h-full touch-manipulation">
      <AdminCard className="h-full p-4 md:p-5">
        <p className="text-[10px] md:text-[11px] font-bold uppercase tracking-[0.12em] text-[#9CA3AF]">{label}</p>
        <p className="text-2xl md:text-3xl font-bold mt-2">{value}</p>
        <p className="text-xs text-[#9CA3AF] mt-1">Appointments</p>
      </AdminCard>
    </a>
  );
}

export function Current() {
  const todayAppointments = bookings.filter((booking) => booking.date === "2026-11-06");
  const readyForPickup = bookings.find((booking) => booking.status === "ready_for_pickup");

  return (
    <div className="apex-admin min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-72 flex-col border-r border-white/10 bg-[#0B0B0B] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:flex">
        <div className="px-5 pt-5 pb-4 border-b border-white/10">
          <div className="text-[22px] font-extrabold tracking-tight"><span className="text-[#FF2AD4]">APEX</span> DETAILING</div>
          <p className="mt-2 text-[10px] uppercase tracking-[0.22em] text-[#9CA3AF]">Control Center</p>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {navItems.map(({ label, icon: Icon, active }) => (
            <a key={label} href="#" className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition duration-200 min-h-11 ${active ? "bg-[#111111] text-white shadow-[inset_2px_0_0_#FF2AD4,0_0_18px_rgba(255,42,212,0.12)]" : "text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]"}`}>
              <Icon className={`w-5 h-5 ${active ? "text-[#FF2AD4]" : "text-current"}`} />{label}
            </a>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-full bg-[#111111] border border-white/10 flex items-center justify-center text-xs font-bold text-white">MG</div>
            <div className="min-w-0"><p className="text-sm font-semibold text-white truncate">Michail Gurov</p><p className="text-xs text-[#9CA3AF]">Admin</p></div>
          </div>
          <button type="button" className="w-full inline-flex items-center justify-center gap-2 min-h-11 h-11 rounded-xl border border-white/10 text-sm text-[#9CA3AF] hover:text-white hover:bg-white/5 transition duration-200"><LogOut className="w-4 h-4" /> Sign out</button>
        </div>
      </aside>

      <div className="min-w-0 lg:pl-72">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050505]/95 backdrop-blur pt-[env(safe-area-inset-top)]">
          <div className="h-14 md:h-16 px-3 md:px-6 flex items-center gap-2">
            <button type="button" className="lg:hidden w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center text-white hover:bg-white/5 touch-manipulation" aria-label="Open menu"><Menu className="w-5 h-5" /></button>
            <h1 className="text-base md:text-lg font-bold text-white truncate">Dashboard</h1>
            <div className="hidden md:flex flex-1 justify-center px-6">
              <div className="relative w-full max-w-2xl">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9CA3AF]" />
                <input placeholder="Search customers, appointments…" className="w-full px-3.5 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-base text-white placeholder:text-gray-500 focus:border-[#FF2AD4] focus:outline-none focus:ring-2 focus:ring-[#FF2AD4]/20 transition duration-200 pl-9 h-11 py-0" />
              </div>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <button type="button" className="md:hidden w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center touch-manipulation" aria-label="Search"><Search className="w-4 h-4" /></button>
              <a href="#" className="w-11 h-11 rounded-full bg-[#111111] border border-white/10 flex items-center justify-center text-[11px] font-bold" title="Michail Gurov">MG</a>
            </div>
          </div>
        </header>

        <main className="px-3 md:px-6 lg:px-8 py-4 md:py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8">
          <div className="w-full space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-xl md:text-2xl font-bold">Good afternoon, Michail</h2>
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 w-full sm:w-auto">
                <GhostButton className="px-3 w-full sm:w-auto"><RefreshCw className="w-4 h-4" /> Refresh</GhostButton>
                <GhostButton className="px-3 w-full sm:w-auto"><CalendarOff className="w-4 h-4" /> Block</GhostButton>
                <a href="#" className="inline-flex items-center justify-center gap-2 min-h-11 h-11 px-4 rounded-xl bg-[#FF2AD4] text-white text-sm font-semibold transition duration-200 hover:bg-[#ff4adc] touch-manipulation w-full sm:w-auto"><Plus className="w-4 h-4" /> New Appointment</a>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 md:gap-4">
              <Kpi label="Today" value="3" />
              <Kpi label="This week" value="9" />
              <Kpi label="Upcoming" value="14" />
            </div>

            <a href="#" className="block touch-manipulation">
              <AdminCard className="p-4 md:p-5 flex items-start gap-3">
                <Clock className="w-5 h-5 text-[#23B9FF] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold text-white">Booking schedule</p>
                  <p className="text-sm text-[#9CA3AF] mt-1">Edit which days and times each package is bookable. Open <span className="text-white">Services</span> in the sidebar, or tap here.</p>
                </div>
              </AdminCard>
            </a>

            {readyForPickup && (
              <AdminCard className="p-4 md:p-5">
                <h3 className="text-base font-bold mb-3">Ready for pickup</h3>
                <p className="text-sm text-[#9CA3AF] mb-3">1 vehicle ready</p>
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-white">{readyForPickup.customer}</p>
                      <p className="text-xs text-[#9CA3AF]">{readyForPickup.vehicle}</p>
                      <p className="text-xs text-[#9CA3AF]">Pickup: 3:30 PM</p>
                    </div>
                    <GhostButton className="shrink-0">View appointment</GhostButton>
                  </div>
                </div>
              </AdminCard>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:items-stretch">
              <div className="flex flex-col gap-4 min-h-0">
                <AdminCard className="p-4 md:p-5 flex-1 flex flex-col min-h-[280px]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-base font-bold">Today's Schedule</h3>
                    <a href="#" className="text-xs font-semibold text-[#9CA3AF] hover:text-white py-1">View calendar</a>
                  </div>
                  <div className="space-y-2">{todayAppointments.map((booking) => <AppointmentRow key={booking.id} booking={booking} />)}</div>
                </AdminCard>
                <AdminCard className="p-4 md:p-5">
                  <h3 className="font-bold mb-3">Follow-ups</h3>
                  <div className="space-y-3">
                    <a href="#" className="block">
                      <p className="text-sm font-medium text-white">Upcoming appointment</p>
                      <p className="text-xs text-[#9CA3AF]">3 confirmed today · next is Sarah Chen</p>
                    </a>
                    <a href="#" className="block">
                      <p className="text-sm font-medium text-white">Customer follow-up</p>
                      <p className="text-xs text-[#9CA3AF]">Emily Wilson · Full Detail</p>
                    </a>
                  </div>
                </AdminCard>
              </div>

              <div className="hidden lg:block min-h-[280px]"><MonthCalendar /></div>
            </div>
          </div>
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#0B0B0B]/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {[
            { label: "Home", icon: LayoutDashboard, active: true },
            { label: "Appts", icon: CalendarClock },
            { label: "Calendar", icon: CalendarDays },
            { label: "Customers", icon: Users },
          ].map(({ label, icon: Icon, active }) => (
            <a key={label} href="#" className={`flex flex-col items-center justify-center gap-0.5 min-h-14 text-[10px] font-bold uppercase tracking-wide touch-manipulation ${active ? "text-[#FF2AD4]" : "text-[#9CA3AF]"}`}><Icon className="w-5 h-5" />{label}</a>
          ))}
          <button type="button" className="flex flex-col items-center justify-center gap-0.5 min-h-14 text-[10px] font-bold uppercase tracking-wide touch-manipulation text-[#9CA3AF]"><MoreHorizontal className="w-5 h-5" />More</button>
        </div>
      </nav>
    </div>
  );
}
