import "./_group.css";
import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Droplets,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Menu,
  MoreHorizontal,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Users,
  X,
} from "lucide-react";

type BookingStatus = "Confirmed" | "In progress" | "Ready for pickup" | "Completed";

type Booking = {
  id: number;
  time: string;
  customer: string;
  vehicle: string;
  service: string;
  duration: string;
  status: BookingStatus;
  phone: string;
  note?: string;
};

const initialBookings: Booking[] = [
  { id: 2418, time: "08:30", customer: "Nina Patel", vehicle: "2022 Porsche Macan", service: "Signature interior + exterior", duration: "3h 30m", status: "In progress", phone: "(415) 555-0184", note: "Child-seat fabric treatment" },
  { id: 2421, time: "10:00", customer: "Marcus Reed", vehicle: "2021 BMW M4", service: "Paint correction · 1-step", duration: "4h", status: "Confirmed", phone: "(415) 555-0127" },
  { id: 2424, time: "12:30", customer: "Leah Kim", vehicle: "2023 Tesla Model Y", service: "Interior refresh", duration: "2h", status: "Confirmed", phone: "(415) 555-0171", note: "Text on arrival" },
  { id: 2415, time: "14:00", customer: "Oliver James", vehicle: "2020 Audi Q5", service: "Full detail + ceramic sealant", duration: "4h 30m", status: "Ready for pickup", phone: "(415) 555-0112" },
];

const followUps = [
  { initials: "OJ", name: "Oliver James", detail: "Pickup window · 2:30–3:00 PM", tag: "PICKUP", color: "cyan" },
  { initials: "MR", name: "Marcus Reed", detail: "Confirm paint correction scope", tag: "CONFIRM", color: "pink" },
  { initials: "AL", name: "Ava Lin", detail: "Review request · completed yesterday", tag: "REVIEW", color: "gold" },
];

const week = [
  { day: "MON", date: "02", count: 3, state: "past" },
  { day: "TUE", date: "03", count: 4, state: "past" },
  { day: "WED", date: "04", count: 2, state: "past" },
  { day: "THU", date: "05", count: 0, state: "blocked" },
  { day: "FRI", date: "06", count: 4, state: "today" },
  { day: "SAT", date: "07", count: 2, state: "normal" },
  { day: "SUN", date: "08", count: 0, state: "closed" },
];

function statusStyle(status: BookingStatus) {
  if (status === "In progress") return "status-live";
  if (status === "Ready for pickup") return "status-ready";
  if (status === "Completed") return "status-done";
  return "status-confirmed";
}

export function Proposed() {
  const [bookings, setBookings] = useState(initialBookings);
  const [activeNav, setActiveNav] = useState("Overview");
  const [notice, setNotice] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [monthOffset, setMonthOffset] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const inProgress = bookings.filter((booking) => booking.status === "In progress").length;
  const ready = bookings.filter((booking) => booking.status === "Ready for pickup").length;
  const capacity = bookings.length;
  const upcoming = bookings.find((booking) => booking.status === "Confirmed");
  const monthTitle = monthOffset === 0 ? "November 2026" : monthOffset > 0 ? "December 2026" : "October 2026";

  const announce = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2800);
  };
  const updateStatus = (id: number, status: BookingStatus) => {
    setBookings((current) => current.map((booking) => booking.id === id ? { ...booking, status } : booking));
    const booking = bookings.find((item) => item.id === id);
    announce(`${booking?.customer ?? "Appointment"} · ${status.toLowerCase()}`);
  };
  const refresh = () => {
    setRefreshing(true);
    window.setTimeout(() => {
      setRefreshing(false);
      announce("Schedule is up to date");
    }, 650);
  };

  const navItems = [
    { name: "Overview", icon: LayoutDashboard },
    { name: "Appointments", icon: ListChecks, count: "04" },
    { name: "Calendar", icon: CalendarDays },
    { name: "Customers", icon: Users },
  ];

  return (
    <div className="apex-admin-mock min-h-screen">
      <style>{`
        .apex-admin-mock{--ink:#f4f1f6;--soft:#a6a0ad;--faint:#706b77;--panel:#111014;--panel-hi:#17151b;--line:rgba(245,237,255,.09);--pink:#ff2ad4;--cyan:#23b9ff;--gold:#f2bd71;color:var(--ink);background:#08070a;min-height:100vh}
        .dashboard-shell{min-height:100vh;display:flex;background:radial-gradient(ellipse at 74% -16%,rgba(76,27,69,.14),transparent 44%),#08070a}
        .apex-sidebar{width:236px;flex:0 0 236px;min-height:100vh;display:flex;flex-direction:column;position:sticky;top:0;height:100vh;padding:23px 15px 15px;background:#0d0c10;border-right:1px solid var(--line);z-index:20}
        .brand-lockup{height:54px;display:flex;align-items:center;gap:11px;padding:0 9px 16px;border-bottom:1px solid var(--line)}
        .brand-mark{height:35px;width:35px;display:grid;place-items:center;border-radius:11px;background:linear-gradient(145deg,rgba(255,42,212,.2),rgba(35,185,255,.14));border:1px solid rgba(255,42,212,.26);color:#ff5cdc}
        .brand-name{font:13px "Michroma",sans-serif;letter-spacing:.05em;color:#fff;line-height:1.35}.brand-name span{display:block;font:700 9px "Mulish",sans-serif;letter-spacing:.22em;color:#aaa4b1}
        .brand-caption{font-size:8px;letter-spacing:.19em;color:#6e6875;margin-top:3px}
        .sidebar-label{font-size:9px;font-weight:800;letter-spacing:.17em;color:#67616e;padding:25px 11px 9px}
        .side-nav{display:grid;gap:4px}
        .side-link{width:100%;height:42px;display:flex;align-items:center;gap:12px;padding:0 11px;border:0;border-radius:8px;background:transparent;color:#a19ba7;text-align:left;font:600 12px "Mulish",sans-serif;cursor:pointer;transition:background .18s,color .18s}
        .side-link:hover{background:rgba(255,255,255,.045);color:#fff}.side-link.active{color:#fff;background:linear-gradient(90deg,rgba(255,42,212,.14),rgba(255,42,212,.025));box-shadow:inset 2px 0 #ff2ad4}
        .side-link.active svg{color:#ff50dc}.nav-count{margin-left:auto;font:700 10px "Mulish",sans-serif;color:#86808b}.side-end{margin-left:auto;color:#625c67}.sidebar-rule{height:1px;background:var(--line);margin:15px 4px 0}
        .sidebar-bottom{margin-top:auto}.shop-status{height:60px;display:flex;align-items:center;gap:10px;padding:0 10px;margin:0 1px 10px;border:1px solid rgba(35,185,255,.11);background:rgba(35,185,255,.035);border-radius:9px}
        .live-dot,.lead-live i,.countdown-dot{width:6px;height:6px;border-radius:50%;background:#6ee2bc;box-shadow:0 0 0 3px rgba(110,226,188,.1);flex:none}
        .shop-status strong,.shop-status small{display:block}.shop-status strong{font-size:11px;font-weight:700}.shop-status small{font-size:10px;color:#87818e;margin-top:4px}.shop-more{margin-left:auto;color:#77717c}
        .profile-row{width:100%;display:flex;align-items:center;gap:10px;padding:12px 8px 2px;border:0;border-top:1px solid var(--line);background:transparent;text-align:left;color:var(--ink);cursor:pointer}
        .avatar{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#312333,#1b1b25);border:1px solid rgba(255,42,212,.25);font-size:10px;font-weight:800;color:#ff8ee9}
        .profile-copy strong,.profile-copy small{display:block}.profile-copy strong{font-size:11px}.profile-copy small{font-size:10px;color:#817b87;margin-top:3px}.profile-settings{margin-left:auto;color:#7d7783}
        .main-column{min-width:0;flex:1}.topbar{height:60px;display:flex;align-items:center;justify-content:space-between;padding:0 32px;border-bottom:1px solid var(--line);background:rgba(9,8,11,.86)}
        .topbar-left,.topbar-actions{display:flex;align-items:center;gap:13px}.breadcrumb{font-size:9px;font-weight:800;letter-spacing:.14em;color:#77717d}.breadcrumb span{color:#d2ccd6}
        .topbar-actions{gap:11px}.topbar-date{font-size:9px;font-weight:800;letter-spacing:.14em;color:#8f8995;padding:0 5px}
        .icon-button{width:34px;height:34px;display:grid;place-items:center;border:1px solid var(--line);border-radius:8px;color:#9f99a5;background:#100f13;cursor:pointer;transition:all .18s}.icon-button:hover{color:white;border-color:rgba(255,42,212,.35)}
        .search-input{width:210px;height:34px;padding:0 11px;border:1px solid rgba(255,42,212,.28);outline:none;border-radius:8px;color:white;background:#141116;font:11px "Mulish",sans-serif}
        .new-booking{height:35px;display:flex;align-items:center;gap:7px;padding:0 13px;border:0;border-radius:7px;background:var(--pink);color:#fff;font:800 11px "Mulish",sans-serif;cursor:pointer;box-shadow:0 5px 18px rgba(255,42,212,.12);transition:transform .18s,background .18s}.new-booking:hover{background:#ff4adc;transform:translateY(-1px)}
        .content-wrap{max-width:1500px;margin:0 auto;padding:28px 32px 16px}
        .page-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:22px}
        .eyebrow,.panel-kicker{margin:0;color:#8e8794;font-size:9px;font-weight:800;letter-spacing:.16em}.eyebrow{display:flex;align-items:center;gap:8px}
        .eyebrow-line{width:16px;height:1px;background:var(--pink)}
        .page-heading h1{margin:8px 0 5px;font-size:clamp(24px,2.4vw,31px);letter-spacing:-.045em;font-weight:700;line-height:1.1;color:#f9f6fa}
        .heading-period{color:var(--pink)}.heading-sub{margin:0;color:#8e8895;font-size:12px}
        .refresh-button{display:flex;align-items:center;gap:8px;padding:0 0 3px;border:0;background:transparent;color:#77717e;font:600 10px "Mulish",sans-serif;cursor:pointer;white-space:nowrap}.refresh-button:hover{color:#d5ced9}.turning{animation:apex-turn .7s linear infinite}@keyframes apex-turn{to{transform:rotate(360deg)}}
        .day-overview{display:grid;grid-template-columns:1.05fr 1fr;gap:12px;margin-bottom:11px}
        .overview-lead,.next-appointment{min-height:151px;border:1px solid var(--line);border-radius:11px;background:linear-gradient(115deg,#151218,#100f13);padding:16px 18px}
        .overview-lead{position:relative;overflow:hidden}.overview-lead:after{content:"";position:absolute;right:-46px;top:-90px;width:190px;height:190px;border-radius:50%;border:1px solid rgba(255,42,212,.07);box-shadow:0 0 0 20px rgba(255,42,212,.018),0 0 0 42px rgba(255,42,212,.012);pointer-events:none}
        .lead-topline{display:flex;align-items:center;gap:8px;color:#a29ba8;font-size:9px;font-weight:800;letter-spacing:.15em}
        .lead-icon{width:26px;height:26px;display:grid;place-items:center;border-radius:7px;color:#ff62df;background:rgba(255,42,212,.11)}
        .lead-live{display:flex;align-items:center;gap:6px;margin-left:auto;font-size:8px;letter-spacing:.12em;color:#72d9b2}
        .lead-live i{width:5px;height:5px}.lead-metrics{display:flex;align-items:center;gap:20px;margin:14px 0 11px}
        .lead-metrics>div:not(.lead-divider){display:flex;flex-direction:column;gap:3px}.lead-metrics strong{font:700 23px "Mulish",sans-serif;letter-spacing:-.05em;color:#f8f4fa}.lead-metrics strong small{font-size:13px;color:#8b8491;font-weight:600}
        .lead-metrics span{font-size:9px;color:#8f8995}.lead-divider{height:32px;width:1px;background:var(--line)}
        .capacity-track,.progress-track{height:3px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden}.capacity-track span{height:100%;display:block;border-radius:4px;background:linear-gradient(90deg,#e51ab8,#ff60de);transition:width .3s}
        .capacity-label{display:flex;justify-content:space-between;margin-top:8px;color:#77717d;font-size:8px;font-weight:800;letter-spacing:.09em}.capacity-label span:last-child{font-weight:600;letter-spacing:0;color:#a39ca8}.capacity-label b{padding:0 4px;color:#665e6c}
        .next-appointment{position:relative;text-align:left;cursor:pointer;color:inherit;transition:border-color .2s,transform .2s;background:linear-gradient(112deg,rgba(35,185,255,.055),transparent 70%),#111014}
        .next-appointment:hover{border-color:rgba(35,185,255,.3);transform:translateY(-1px)}
        .next-top{display:flex;align-items:center;justify-content:space-between;color:#a19ba7;font-size:9px;font-weight:800;letter-spacing:.15em}
        .next-countdown{display:flex;align-items:center;gap:7px;color:#67cdf5;font-size:8px;letter-spacing:.1em}.countdown-dot{width:5px;height:5px;background:var(--cyan);box-shadow:none}
        .next-main{display:flex;align-items:center;gap:15px;margin-top:20px}
        .next-time{font-size:31px;line-height:1;font-weight:700;letter-spacing:-.06em;color:#f8f5fa;white-space:nowrap}.next-time small{font-size:10px;letter-spacing:.08em;color:#8e8894;margin-left:4px}
        .next-detail{display:flex;flex-direction:column;gap:3px;min-width:0}.next-detail strong{font-size:12px}.next-detail span{font-size:10px;color:#9b95a1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.next-detail .next-service{color:#6e6875;font-size:9px}
        .next-arrow{margin-left:auto;color:#68cef5;flex:none}
        .status-strip{min-height:46px;display:flex;align-items:center;gap:24px;padding:0 15px;border:1px solid var(--line);border-radius:9px;background:#100f13;margin-bottom:17px}
        .status-item{display:flex;align-items:center;gap:7px;white-space:nowrap}.status-dot{width:6px;height:6px;border-radius:50%}.dot-confirmed{background:#b6a8c1}.dot-progress{background:var(--pink);box-shadow:0 0 8px rgba(255,42,212,.4)}.dot-ready{background:var(--cyan)}
        .status-name{font-size:9px;color:#99929e}.status-item strong{font-size:10px;color:#eae5ee}.status-attention{margin-left:auto;color:#72cef0;font-size:9px}.status-attention span{color:#b3aeba}
        .dashboard-grid{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(330px,.92fr);gap:14px;align-items:start}
        .panel{border:1px solid var(--line);border-radius:10px;background:linear-gradient(150deg,rgba(255,255,255,.018),transparent 38%),#100f13}
        .schedule-panel{overflow:hidden}.panel-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 18px 14px}
        .panel-kicker{font-size:8px;color:#79727f;letter-spacing:.16em;margin-bottom:5px}
        .panel-header h2{margin:0;color:#f5f1f7;font-size:15px;line-height:1.2;font-weight:700;letter-spacing:-.025em}
        .section-count{font:700 9px "Mulish",sans-serif;letter-spacing:.08em;color:#86808c;margin-left:5px;vertical-align:2px}
        .text-action{display:flex;align-items:center;gap:7px;border:0;background:transparent;color:#a39ca8;font:700 9px "Mulish",sans-serif;cursor:pointer;white-space:nowrap}.text-action:hover{color:#ff73e1}
        .schedule-date-row{height:27px;display:flex;align-items:center;justify-content:space-between;padding:0 18px;background:rgba(255,255,255,.022);border-top:1px solid rgba(255,255,255,.035);border-bottom:1px solid rgba(255,255,255,.05);color:#78717e;font-size:8px;font-weight:800;letter-spacing:.14em}
        .schedule-date-row i{color:#4e4853;font-style:normal;padding:0 3px}
        .appointment-list{padding:2px 14px 0}
        .appointment-row{display:grid;grid-template-columns:49px minmax(0,1fr);gap:0;position:relative;padding-top:10px}
        .timeline-col{position:relative;padding-top:9px}.appointment-time{font-size:10px;font-weight:800;color:#d3cdd7;letter-spacing:.02em}
        .timeline-line{position:absolute;left:31px;top:28px;bottom:-11px;width:1px;background:linear-gradient(#493f4c,rgba(73,63,76,.16))}
        .row-active .timeline-col:before{content:"";position:absolute;left:28px;top:11px;width:7px;height:7px;border-radius:50%;background:var(--pink);box-shadow:0 0 0 4px rgba(255,42,212,.12);z-index:1}
        .row-active .appointment-time{color:#ff79e3}
        .appointment-card{min-width:0;padding:10px 11px 9px;border:1px solid rgba(255,255,255,.065);border-radius:8px;background:#151319;transition:border-color .18s,background .18s}
        .appointment-card:hover{border-color:rgba(255,255,255,.12);background:#18161c}.row-active .appointment-card{border-color:rgba(255,42,212,.2);background:linear-gradient(100deg,rgba(255,42,212,.045),transparent 65%),#151319}
        .appointment-main{display:flex;align-items:flex-start;gap:10px;min-width:0}
        .service-avatar{width:30px;height:30px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.08);border-radius:8px;background:#211b25;color:#d894d0;flex:none}
        .service-avatar-1{background:#192126;color:#71c6e7}.service-avatar-2{background:#1c2025;color:#88c7dc}.service-avatar-3{background:#201d19;color:#dfb277}
        .appointment-copy{min-width:0;flex:1}.customer-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.customer-line strong{font-size:11px;color:#f2edf4}
        .booking-status{display:inline-flex;align-items:center;gap:5px;padding:3px 6px;border-radius:20px;font-size:8px;font-weight:700;white-space:nowrap}
        .booking-status i{width:4px;height:4px;border-radius:50%;background:currentColor}.status-live{background:rgba(255,42,212,.1);color:#ff72e2}.status-ready{background:rgba(35,185,255,.1);color:#6fcdf3}.status-done{background:rgba(110,226,188,.1);color:#78d8b6}.status-confirmed{background:rgba(185,171,197,.08);color:#b4aabc}
        .appointment-copy p{margin:4px 0 6px;color:#aaa3af;font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.appointment-copy p span{color:#5f5965}
        .booking-meta{display:flex;align-items:center;gap:10px;color:#77717d;font-size:8px}.booking-meta>span{display:inline-flex;align-items:center;gap:4px}.booking-meta svg{color:#716b77}
        .booking-note{color:#b5aab8!important}.booking-note:before{content:"";width:3px;height:3px;background:#8e8793;border-radius:50%;margin-right:1px}
        .row-more{width:26px;height:26px;display:grid;place-items:center;border:0;border-radius:6px;background:transparent;color:#756f7b;cursor:pointer}.row-more:hover{background:rgba(255,255,255,.06);color:white}
        .work-progress{display:flex;align-items:center;gap:9px;margin:10px 0 1px 40px}.work-progress .progress-track{width:80px}.work-progress .progress-track span{display:block;width:48%;height:100%;border-radius:4px;background:var(--pink)}.work-progress>span{font-size:8px;color:#8f8895}
        .booking-actions{display:flex;gap:7px;margin:10px 0 0 40px}
        .action-primary,.action-secondary,.pickup-inline button{height:27px;display:inline-flex;align-items:center;justify-content:center;gap:5px;border-radius:6px;padding:0 9px;font:700 9px "Mulish",sans-serif;cursor:pointer;transition:all .16s}
        .action-primary{background:rgba(255,42,212,.15);border:1px solid rgba(255,42,212,.23);color:#ff8be8}.action-primary:hover{background:var(--pink);color:#fff}
        .action-secondary{background:transparent;border:1px solid rgba(255,255,255,.09);color:#98919d}.action-secondary:hover{border-color:#74697a;color:#fff}
        .pickup-inline{display:flex;align-items:center;justify-content:space-between;margin:9px 0 0 40px}.pickup-inline>span{display:flex;align-items:center;gap:5px;color:#68caf0;font-size:8px;font-weight:800;letter-spacing:.08em}.pickup-inline button{height:25px;border:1px solid rgba(35,185,255,.18);background:rgba(35,185,255,.08);color:#81d5f6}
        .pickup-inline button:hover{background:rgba(35,185,255,.18)}
        .schedule-footer,.attention-footer{width:100%;height:39px;display:flex;align-items:center;justify-content:center;gap:7px;border:0;border-top:1px solid var(--line);background:rgba(255,255,255,.012);color:#8d8693;font:700 9px "Mulish",sans-serif;cursor:pointer;transition:color .16s}
        .schedule-footer:hover,.attention-footer:hover{color:#ff79e3}
        .right-rail{display:grid;gap:12px}.attention-panel{overflow:hidden}
        .attention-header{padding-bottom:12px}.attention-count{display:inline-grid;place-items:center;width:20px;height:17px;margin-left:5px;border-radius:5px;background:rgba(255,42,212,.12);color:#ff82e6;font-size:8px;letter-spacing:.04em;vertical-align:1px}
        .small-icon{width:29px;height:29px;border-color:transparent;background:transparent}
        .attention-list{padding:0 15px}.attention-row{position:relative;display:flex;align-items:center;gap:9px;min-height:53px}
        .attention-avatar{width:29px;height:29px;display:grid;place-items:center;border-radius:8px;font-size:8px;font-weight:800;flex:none}
        .avatar-cyan{background:rgba(35,185,255,.1);color:#7bd6fa}.avatar-pink{background:rgba(255,42,212,.1);color:#ff83e6}.avatar-gold{background:rgba(242,189,113,.1);color:#f0c27d}
        .attention-copy{min-width:0;flex:1}.attention-copy strong{display:block;font-size:10px;color:#e9e4ec}.attention-copy span{display:block;margin-top:3px;font-size:8px;color:#827b88;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .attention-tag{height:21px;padding:0 7px;border-radius:5px;font:800 7px "Mulish",sans-serif;letter-spacing:.08em;cursor:pointer}
        .tag-cyan{border:1px solid rgba(35,185,255,.17);background:rgba(35,185,255,.07);color:#71c9ef}.tag-pink{border:1px solid rgba(255,42,212,.17);background:rgba(255,42,212,.06);color:#f27bd8}.tag-gold{border:1px solid rgba(242,189,113,.18);background:rgba(242,189,113,.07);color:#e9bc78}
        .tag-cyan:hover{background:rgba(35,185,255,.18)}.tag-pink:hover{background:rgba(255,42,212,.15)}.tag-gold:hover{background:rgba(242,189,113,.15)}
        .attention-separator{position:absolute;bottom:0;left:38px;right:0;height:1px;background:rgba(255,255,255,.045)}
        .attention-footer{margin-top:5px}
        .week-panel{padding-bottom:12px}
        .week-header{padding-bottom:13px}.month-controls{display:flex;gap:4px}.month-controls button{width:27px;height:27px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.08);border-radius:6px;color:#9d96a3;background:transparent;cursor:pointer}.month-controls button:hover{border-color:rgba(35,185,255,.3);color:var(--cyan)}
        .week-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;padding:0 13px}
        .week-day{height:70px;display:flex;align-items:center;flex-direction:column;gap:5px;padding:7px 2px;border:1px solid transparent;border-radius:7px;background:rgba(255,255,255,.025);color:#77717c;cursor:pointer;transition:all .15s}
        .week-day:hover{border-color:rgba(255,255,255,.12);color:white}.week-day>span{font-size:7px;font-weight:800;letter-spacing:.1em}.week-day strong{font-size:12px;color:#d8d2dc;font-weight:700}
        .week-day i{width:15px;height:15px;display:grid;place-items:center;border-radius:50%;background:rgba(255,42,212,.14);color:#ff83e6;font-size:8px;font-style:normal}
        .week-day i.dot-today{background:var(--pink);color:white}.week-day em{font-size:6px;letter-spacing:.04em;font-style:normal;color:#55505a;margin-top:3px}
        .week-day.week-today{border-color:rgba(255,42,212,.33);background:linear-gradient(180deg,rgba(255,42,212,.11),rgba(255,42,212,.03))}
        .week-day.week-today>span,.week-day.week-today strong{color:#ff8ae7}.week-day.week-blocked{background:rgba(35,185,255,.04)}.week-day.week-blocked em{color:#56bce6}.week-day.week-closed{opacity:.55}
        .week-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 14px 0;padding-top:10px;border-top:1px solid rgba(255,255,255,.055)}
        .week-bottom>span,.week-bottom button{display:flex;align-items:center;gap:6px;font-size:8px;color:#827b88}.calendar-marker{width:6px;height:6px;border-radius:2px;background:#23b9ff}
        .week-bottom button{border:0;background:transparent;color:#a49daa;font:700 8px "Mulish",sans-serif;cursor:pointer}.week-bottom button:hover{color:#6fcff4}
        .schedule-tip{height:55px;display:flex;align-items:center;gap:10px;padding:0 13px;text-align:left;border:1px solid rgba(35,185,255,.12);border-radius:9px;background:linear-gradient(95deg,rgba(35,185,255,.055),rgba(255,255,255,.012));color:#9f99a5;cursor:pointer;transition:border-color .18s}
        .schedule-tip:hover{border-color:rgba(35,185,255,.3)}.tip-icon{width:29px;height:29px;display:grid;place-items:center;border-radius:7px;color:#69c9ed;background:rgba(35,185,255,.1)}
        .schedule-tip>span:nth-child(2){display:flex;flex:1;flex-direction:column;gap:3px}.schedule-tip strong{font-size:10px;color:#e8e3eb}.schedule-tip small{font-size:8px;color:#837c89}.schedule-tip>svg{color:#6fcdf1}
        .dashboard-footer{display:flex;justify-content:space-between;align-items:center;padding:17px 2px 0;color:#57515d;font-size:7px;font-weight:800;letter-spacing:.14em}.dashboard-footer i{font-style:normal;padding:0 4px;color:#3f3944}.dashboard-footer span:last-child{display:flex;align-items:center;gap:5px;color:#6b837b}.dashboard-footer svg{color:#78d8b6}
        .toast{position:fixed;right:25px;bottom:22px;z-index:60;display:flex;align-items:center;gap:9px;padding:11px 15px;border:1px solid rgba(110,226,188,.2);border-radius:9px;background:#17151a;color:#eae5ed;font-size:11px;box-shadow:0 12px 38px rgba(0,0,0,.4);animation:apex-toast .2s ease-out}
        .toast>span{width:20px;height:20px;display:grid;place-items:center;border-radius:50%;background:rgba(110,226,188,.12);color:#78d8b6}
        @keyframes apex-toast{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
        .mobile-menu,.mobile-close,.sidebar-scrim{display:none}
        @media(max-width:1080px){.content-wrap{padding:24px 22px 14px}.topbar{padding:0 22px}.dashboard-grid{grid-template-columns:minmax(0,1.35fr) minmax(295px,.9fr)}.status-strip{gap:15px}.overview-lead,.next-appointment{padding:15px}.lead-metrics{gap:14px}}
        @media(max-width:820px){.apex-sidebar{position:fixed;left:0;top:0;transform:translateX(-102%);transition:transform .22s ease;width:min(280px,84vw);height:100dvh;min-height:100dvh;box-shadow:16px 0 45px rgba(0,0,0,.35)}.apex-sidebar.sidebar-open{transform:translateX(0)}.sidebar-scrim{display:block;position:fixed;inset:0;z-index:15;background:rgba(0,0,0,.63);border:0}.mobile-menu{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--line);border-radius:7px;background:#100f13;color:#ddd7e1}.mobile-close{display:grid;place-items:center;width:28px;height:28px;margin-left:auto;border:0;background:transparent;color:#aaa}.dashboard-grid{grid-template-columns:minmax(0,1.25fr) minmax(265px,.85fr);gap:10px}.content-wrap{padding:21px 18px 14px}.topbar{height:56px;padding:0 18px}.breadcrumb{font-size:8px}.right-rail{gap:10px}.status-strip{gap:12px;padding:0 11px}.status-name{font-size:8px}.status-attention{gap:5px}.status-attention span{font-size:8px}}
        @media(max-width:660px){.topbar{padding:0 14px}.topbar-date{display:none}.topbar-actions{gap:7px}.new-booking{width:35px;padding:0;justify-content:center}.new-booking span{display:none}.content-wrap{padding:20px 14px 18px}.page-heading{align-items:flex-start;margin-bottom:17px}.page-heading h1{font-size:25px}.heading-sub{font-size:11px}.refresh-button{font-size:0;width:32px;height:32px;justify-content:center;border:1px solid var(--line);border-radius:7px;padding:0;margin-top:8px}.refresh-button svg{width:15px;height:15px}
          .day-overview{grid-template-columns:1fr;gap:9px}.overview-lead,.next-appointment{min-height:138px;padding:14px 15px}.lead-metrics{margin:11px 0 9px;gap:18px}.lead-metrics strong{font-size:21px}.next-main{margin-top:15px}.next-time{font-size:27px}.next-appointment{min-height:117px}.status-strip{overflow-x:auto;min-height:42px;gap:17px;margin-bottom:13px;scrollbar-width:none}.status-strip::-webkit-scrollbar{display:none}.status-item{gap:6px}.status-name{font-size:8px}.status-attention{display:none}
          .dashboard-grid{grid-template-columns:1fr;gap:11px}.right-rail{display:grid;grid-template-columns:1fr}.panel-header{padding:15px 14px 12px}.schedule-date-row{padding:0 14px}.appointment-list{padding:2px 10px 0}.appointment-row{grid-template-columns:45px minmax(0,1fr)}.timeline-line{left:29px}.row-active .timeline-col:before{left:26px}.appointment-card{padding:9px}.appointment-copy p{font-size:8px}.customer-line strong{font-size:10px}.booking-status{font-size:7px;padding:3px 5px}.service-avatar{width:28px;height:28px}
          .week-day{height:66px}.dashboard-footer{padding-top:13px}.dashboard-footer span{font-size:6px}.attention-list{padding:0 13px}
        }
        @media(max-width:390px){.content-wrap{padding-left:11px;padding-right:11px}.page-heading h1{font-size:23px}.lead-metrics{gap:12px}.lead-metrics strong{font-size:20px}.lead-metrics span{font-size:8px}.capacity-label{font-size:7px}.week-days{gap:2px;padding:0 8px}.week-day>span{font-size:6px}.week-day{height:63px}.appointment-row{grid-template-columns:41px minmax(0,1fr)}.appointment-time{font-size:9px}.timeline-line{left:26px}.row-active .timeline-col:before{left:23px}.work-progress{margin-left:37px}.booking-actions,.pickup-inline{margin-left:37px}}
      `}</style>
      <div className="dashboard-shell">
        <aside className={`apex-sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
          <div className="brand-lockup">
            <div className="brand-mark"><Droplets size={22} strokeWidth={2.4} /></div>
            <div>
              <div className="brand-name">APEX<span>DETAILING</span></div>
              <div className="brand-caption">OWNER CONTROL</div>
            </div>
            <button className="mobile-close" aria-label="Close menu" onClick={() => setMobileOpen(false)}><X size={18} /></button>
          </div>
          <div className="sidebar-label">WORKSPACE</div>
          <nav className="side-nav" aria-label="Main navigation">
            {navItems.map(({ name, icon: Icon, count }) => (
              <button key={name} className={`side-link ${activeNav === name ? "active" : ""}`} onClick={() => { setActiveNav(name); setMobileOpen(false); }}>
                <Icon size={18} strokeWidth={1.8} />
                <span>{name}</span>
                {count && <span className="nav-count">{count}</span>}
              </button>
            ))}
          </nav>
          <div className="sidebar-rule" />
          <div className="sidebar-label">SHOP TOOLS</div>
          <button className="side-link" onClick={() => announce("Booking schedule settings opened")}><Clock3 size={18} /><span>Booking schedule</span><ArrowUpRight size={14} className="side-end" /></button>
          <button className="side-link" onClick={() => announce("Blocked dates opened")}><CalendarOff size={18} /><span>Blocked dates</span></button>
          <div className="sidebar-bottom">
            <div className="shop-status">
              <span className="live-dot" />
              <div><strong>Shop is open</strong><small>Today · 8:00 AM–6:00 PM</small></div>
              <MoreHorizontal size={18} className="shop-more" />
            </div>
            <button className="profile-row" onClick={() => announce("Account settings")}>
              <div className="avatar">MG</div>
              <div className="profile-copy"><strong>Michael Grant</strong><small>Owner</small></div>
              <Settings2 size={16} className="profile-settings" />
            </button>
          </div>
        </aside>

        {mobileOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}

        <main className="main-column">
          <header className="topbar">
            <div className="topbar-left">
              <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
              <div className="breadcrumb">APEX / <span>{activeNav.toUpperCase()}</span></div>
            </div>
            <div className="topbar-actions">
              {searchOpen && <input className="search-input" autoFocus placeholder="Find an appointment…" onKeyDown={(event) => { if (event.key === "Escape") setSearchOpen(false); }} />}
              <button className="icon-button search-toggle" aria-label="Search appointments" onClick={() => setSearchOpen(!searchOpen)}><Search size={18} /></button>
              <span className="topbar-date">FRI, NOV 06</span>
              <button className="new-booking" onClick={() => announce("New appointment form opened")}><Plus size={17} /><span>New appointment</span></button>
            </div>
          </header>

          <div className="content-wrap">
            <section className="page-heading">
              <div>
                <p className="eyebrow"><span className="eyebrow-line" /> FRIDAY, NOVEMBER 6, 2026</p>
                <h1>Good morning, Michael<span className="heading-period">.</span></h1>
                <p className="heading-sub">Here’s the shape of your day at the shop.</p>
              </div>
              <button className="refresh-button" onClick={refresh} aria-label="Refresh schedule"><RefreshCw size={15} className={refreshing ? "turning" : ""} /><span>{refreshing ? "Updating" : "Last updated 9:12 AM"}</span></button>
            </section>

            <section className="day-overview" aria-label="Today's operational summary">
              <div className="overview-lead">
                <div className="lead-topline"><span className="lead-icon"><Gauge size={17} /></span><span>DAY AT A GLANCE</span><span className="lead-live"><i /> LIVE</span></div>
                <div className="lead-metrics">
                  <div><strong>{capacity}<small> / 5</small></strong><span>booked today</span></div>
                  <div className="lead-divider" />
                  <div><strong>{inProgress}</strong><span>in the bay</span></div>
                  <div className="lead-divider" />
                  <div><strong>{ready}</strong><span>ready to go</span></div>
                </div>
                <div className="capacity-track"><span style={{ width: `${Math.min((capacity / 5) * 100, 100)}%` }} /></div>
                <div className="capacity-label"><span>DAILY CAPACITY</span><span>{capacity} of 5 slots filled <b>·</b> 1 open</span></div>
              </div>
              <button className="next-appointment" onClick={() => announce(`Appointment #${upcoming?.id ?? "—"} details opened`)}>
                <div className="next-top"><span>NEXT UP</span><span className="next-countdown"><span className="countdown-dot" /> IN 48 MIN</span></div>
                <div className="next-main">
                  <div className="next-time">{upcoming?.time ?? "—"}<small>AM</small></div>
                  <div className="next-detail">
                    <strong>{upcoming?.customer ?? "No upcoming booking"}</strong>
                    <span>{upcoming?.vehicle ?? "Enjoy the clear bay"}</span>
                    <span className="next-service">{upcoming?.service ?? "Open for a new appointment"}</span>
                  </div>
                  <ArrowRight className="next-arrow" size={18} />
                </div>
              </button>
            </section>

            <section className="status-strip" aria-label="Appointment status counts">
              <div className="status-item"><span className="status-dot dot-confirmed" /><span className="status-name">Confirmed</span><strong>{bookings.filter((b) => b.status === "Confirmed").length}</strong></div>
              <div className="status-item"><span className="status-dot dot-progress" /><span className="status-name">In progress</span><strong>{inProgress}</strong></div>
              <div className="status-item"><span className="status-dot dot-ready" /><span className="status-name">Ready for pickup</span><strong>{ready}</strong></div>
              <div className="status-item status-attention"><Sparkles size={14} /><span>{ready > 0 ? "1 pickup needs a handoff" : "No pickup handoffs due"}</span><ArrowRight size={14} /></div>
            </section>

            <div className="dashboard-grid">
              <section className="panel schedule-panel">
                <div className="panel-header">
                  <div>
                    <p className="panel-kicker">ON THE FLOOR</p>
                    <h2>Today’s schedule <span className="section-count">04</span></h2>
                  </div>
                  <button className="text-action" onClick={() => { setActiveNav("Appointments"); announce("Showing all appointments"); }}>All appointments <ArrowRight size={14} /></button>
                </div>
                <div className="schedule-date-row"><span>NOVEMBER 6</span><span>4 BOOKINGS <i>·</i> 14H TOTAL</span></div>
                <div className="appointment-list">
                  {bookings.slice(0, showAll ? bookings.length : 4).map((booking, index) => (
                    <article className={`appointment-row ${booking.status === "In progress" ? "row-active" : ""}`} key={booking.id}>
                      <div className="timeline-col">
                        <span className="appointment-time">{booking.time}</span>
                        {index < bookings.length - 1 && <span className="timeline-line" />}
                      </div>
                      <div className="appointment-card">
                        <div className="appointment-main">
                          <div className={`service-avatar service-avatar-${index}`}><Droplets size={16} /></div>
                          <div className="appointment-copy">
                            <div className="customer-line"><strong>{booking.customer}</strong><span className={`booking-status ${statusStyle(booking.status)}`}><i />{booking.status}</span></div>
                            <p>{booking.vehicle}<span> · </span>{booking.service}</p>
                            <div className="booking-meta"><span><Clock3 size={12} />{booking.duration}</span>{booking.note && <span className="booking-note">{booking.note}</span>}</div>
                          </div>
                          <button className="row-more" aria-label={`More options for ${booking.customer}`} onClick={() => announce(`More options for ${booking.customer}`)}><MoreHorizontal size={18} /></button>
                        </div>
                        {booking.status === "In progress" && <div className="work-progress"><div className="progress-track"><span /></div><span>Detailing · 42m elapsed</span></div>}
                        {booking.status === "Ready for pickup" && <div className="pickup-inline"><span><Check size={13} /> VEHICLE FINISHED</span><button onClick={() => announce(`Called ${booking.customer}`)}><Phone size={13} /> Call for pickup</button></div>}
                        {booking.status === "Confirmed" && <div className="booking-actions">
                          <button className="action-primary" onClick={() => updateStatus(booking.id, "In progress")}><Sparkles size={13} /> Start detailing</button>
                          <button className="action-secondary" onClick={() => announce(`Appointment #${booking.id} details opened`)}>Details</button>
                        </div>}
                      </div>
                    </article>
                  ))}
                </div>
                <button className="schedule-footer" onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : "View full appointment list"} <ArrowRight size={14} /></button>
              </section>

              <div className="right-rail">
                <section className="panel attention-panel">
                  <div className="panel-header attention-header">
                    <div><p className="panel-kicker">DON’T LET THESE SLIP</p><h2>Needs attention <span className="attention-count">03</span></h2></div>
                    <button className="icon-button small-icon" aria-label="More attention options" onClick={() => announce("Attention queue options")}><MoreHorizontal size={17} /></button>
                  </div>
                  <div className="attention-list">
                    {followUps.map((item, index) => (
                      <div className="attention-row" key={item.initials}>
                        <div className={`attention-avatar avatar-${item.color}`}>{item.initials}</div>
                        <div className="attention-copy"><strong>{item.name}</strong><span>{item.detail}</span></div>
                        <button className={`attention-tag tag-${item.color}`} onClick={() => item.tag === "PICKUP" ? updateStatus(2415, "Completed") : announce(`${item.tag.toLowerCase()} follow-up opened`)}>{item.tag === "PICKUP" ? "DONE" : item.tag}</button>
                        {index < followUps.length - 1 && <span className="attention-separator" />}
                      </div>
                    ))}
                  </div>
                  <button className="attention-footer" onClick={() => announce("Follow-up queue opened")}>View follow-up queue <ArrowRight size={14} /></button>
                </section>

                <section className="panel week-panel">
                  <div className="panel-header week-header">
                    <div><p className="panel-kicker">PLAN AHEAD</p><h2>{monthTitle}</h2></div>
                    <div className="month-controls">
                      <button aria-label="Previous month" onClick={() => setMonthOffset((offset) => Math.max(-1, offset - 1))}><ChevronLeft size={16} /></button>
                      <button aria-label="Next month" onClick={() => setMonthOffset((offset) => Math.min(1, offset + 1))}><ChevronRight size={16} /></button>
                    </div>
                  </div>
                  <div className="week-days">
                    {week.map((item) => (
                      <button key={item.date} className={`week-day ${item.state === "today" ? "week-today" : ""} ${item.state === "blocked" ? "week-blocked" : ""} ${item.state === "closed" ? "week-closed" : ""}`} onClick={() => announce(item.state === "blocked" ? "Thursday is blocked" : `${item.day}, November ${item.date} schedule selected`)}>
                        <span>{item.day}</span><strong>{item.date}</strong>
                        {item.count > 0 ? <i className={item.state === "today" ? "dot-today" : ""}>{item.count}</i> : <em>{item.state === "blocked" ? "OFF" : item.state === "closed" ? "—" : "OPEN"}</em>}
                      </button>
                    ))}
                  </div>
                  <div className="week-bottom">
                    <span><span className="calendar-marker" /> Thu 05 · Personal day</span>
                    <button onClick={() => announce("Full calendar opened")}>Open calendar <ArrowRight size={13} /></button>
                  </div>
                </section>

                <button className="schedule-tip" onClick={() => announce("Booking schedule settings opened")}>
                  <span className="tip-icon"><Clock3 size={17} /></span>
                  <span><strong>Booking schedule</strong><small>Adjust packages, days &amp; available times</small></span>
                  <ArrowUpRight size={15} />
                </button>
              </div>
            </div>
            <footer className="dashboard-footer"><span>APEX DETAILING <i>·</i> SHOP FLOOR</span><span>YOU’RE ALL CAUGHT UP <Check size={12} /></span></footer>
          </div>
        </main>
      </div>
      {notice && <div className="toast"><span><Check size={14} /></span>{notice}</div>}
    </div>
  );
}

export default Proposed;
