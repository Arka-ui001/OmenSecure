import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ShieldCheck,
  ChevronDown,
  ArrowRight,
  Search,
  PhoneCall,
  Menu,
  X,
} from 'lucide-react';

const SAFETY_TOOLS = [
  {
    num: '01',
    title: 'Safe Route Comparison',
    desc: 'Compare shortest distance vs. lower-risk paths by time of day.',
    to: '/map',
  },
  {
    num: '02',
    title: 'Live Journey Monitoring',
    desc: 'Segment-by-segment trip tracking with route deviation alerts.',
    to: '/map',
  },
  {
    num: '03',
    title: 'Report a Street Hazard',
    desc: 'Pin unlit stretches or unsafe locations into the verification queue.',
    to: '/map?report=1',
  },
  {
    num: '04',
    title: 'Durgapur Safety Facilities',
    desc: 'Locate nearby police stations, hospitals, and transit hubs.',
    to: '/map',
  },
];

const RESOURCE_LINKS = [
  {
    title: 'Terms and Conditions',
    desc: 'Platform scope, emergency notices, and community guidelines.',
    to: '/terms',
  },
  {
    title: 'Privacy Policy',
    desc: 'Ephemeral location processing and DPDP data protection.',
    to: '/privacy',
  },
];

export default function Navbar({ onTriggerSOS }) {
  const location = useLocation();
  const isDarkSurface = location.pathname === '/map' || location.pathname === '/admin';

  const [openMenu, setOpenMenu] = useState(null); // 'tools' | 'resources' | null
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toolQuery, setToolQuery] = useState('');
  const navRef = useRef(null);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
    setToolQuery('');
  }, [location.pathname, location.search]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const filteredTools = SAFETY_TOOLS.filter(
    (item) =>
      item.title.toLowerCase().includes(toolQuery.toLowerCase()) ||
      item.desc.toLowerCase().includes(toolQuery.toLowerCase())
  );

  const linkClass = (path) => {
    const active = location.pathname === path;
    const base =
      'relative py-0.5 font-sans font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs';

    if (isDarkSurface) {
      return `${base} ${
        active
          ? 'text-white after:absolute after:inset-x-0 after:-bottom-1 after:h-[2px] after:bg-blue-400'
          : 'text-slate-300 hover:text-white'
      }`;
    }

    return `${base} ${
      active
        ? 'text-[#1E4B8F] after:absolute after:inset-x-0 after:-bottom-1 after:h-[2px] after:bg-[#1E4B8F]'
        : 'text-slate-600 hover:text-slate-950'
    }`;
  };

  return (
    <header
      ref={navRef}
      className={`relative z-40 w-full h-[60px] px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-3 bg-transparent transition-colors ${
        isDarkSurface ? 'text-slate-100 border-b border-slate-800' : 'text-slate-900'
      }`}
    >
      {/* Left: Clean Brand Mark */}
      <Link
        to="/"
        className="inline-flex items-center gap-2 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-md"
      >
        <ShieldCheck
          className={`w-6 h-6 ${isDarkSurface ? 'text-blue-400' : 'text-[#1E4B8F]'}`}
          strokeWidth={2.2}
        />
        <span className="text-[16px] sm:text-[17px] tracking-tight">
          <span className="font-bold">OMEN</span>
          <span className={`font-light ml-1 ${isDarkSurface ? 'text-slate-300' : 'text-slate-600'}`}>
            SECURE
          </span>
        </span>
      </Link>

      {/* Center: Transparent Bordered Navigation Container */}
      <nav
        aria-label="Primary navigation"
        className={`hidden md:flex items-center gap-7 px-7 py-2 rounded-lg border bg-transparent text-[13.5px] tracking-[-0.01em] ${
          isDarkSurface ? 'border-white/25' : 'border-slate-300'
        }`}
      >
        <Link
          to="/"
          aria-current={location.pathname === '/' ? 'page' : undefined}
          className={linkClass('/')}
        >
          Home
        </Link>

        {/* Safety Tools Mega Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'tools' ? null : 'tools')}
            aria-expanded={openMenu === 'tools'}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1 font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs ${
              isDarkSurface
                ? 'text-slate-200 hover:text-white'
                : 'text-slate-800 hover:text-[#1E4B8F]'
            }`}
          >
            <span>Safety Tools</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                openMenu === 'tools' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openMenu === 'tools' && (
            <div
              role="menu"
              aria-label="Safety Tools"
              className="absolute left-1/2 -translate-x-1/2 top-[calc(100%+16px)] w-[540px] rounded-lg border border-slate-200 bg-white text-slate-900 shadow-2xl p-4 space-y-3 z-50"
            >
              {/* Search Bar */}
              <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-800">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="search"
                  value={toolQuery}
                  onChange={(e) => setToolQuery(e.target.value)}
                  placeholder="Find a safety feature (route, hazard, hospital, police)..."
                  className="w-full bg-transparent focus:outline-none text-xs"
                />
              </div>

              {/* 2-Column Structured Tools Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                {filteredTools.map((tool) => (
                  <Link
                    key={tool.num}
                    to={tool.to}
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="group p-3 rounded-md border border-slate-200/80 bg-slate-50/70 hover:border-[#1E4B8F]/50 hover:bg-blue-50/40 transition-colors duration-150 flex flex-col justify-between gap-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono text-[#1E4B8F] font-semibold">
                        {tool.num}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1E4B8F] group-hover:translate-x-0.5 transition-all duration-150" />
                    </div>
                    <div className="text-xs font-semibold text-slate-900">{tool.title}</div>
                    <p className="text-[11px] leading-snug text-slate-500">{tool.desc}</p>
                  </Link>
                ))}
                {filteredTools.length === 0 && (
                  <div className="col-span-2 py-4 text-center text-xs text-slate-400">
                    No matching features found.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <Link
          to="/map"
          aria-current={location.pathname === '/map' ? 'page' : undefined}
          className={linkClass('/map')}
        >
          Safe Routes
        </Link>

        {/* Resources Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'resources' ? null : 'resources')}
            aria-expanded={openMenu === 'resources'}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1 font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs ${
              isDarkSurface
                ? 'text-slate-200 hover:text-white'
                : 'text-slate-800 hover:text-[#1E4B8F]'
            }`}
          >
            <span>Resources</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                openMenu === 'resources' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openMenu === 'resources' && (
            <div
              role="menu"
              aria-label="Resources"
              className="absolute left-1/2 -translate-x-1/2 top-[calc(100%+16px)] w-72 rounded-lg border border-slate-200 bg-white text-slate-900 shadow-2xl p-2 space-y-1 z-50"
            >
              {RESOURCE_LINKS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="group flex items-center justify-between p-2.5 rounded-md hover:bg-slate-100 transition-colors duration-150"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-500">{item.desc}</div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform duration-150 shrink-0" />
                </Link>
              ))}
            </div>
          )}
        </div>
      </nav>

      {/* Right: Standout Emergency SOS CTA + Mobile Menu Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onTriggerSOS}
          className="px-3.5 sm:px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs sm:text-[13px] font-semibold shadow-sm hover:shadow transition-all duration-150 inline-flex items-center gap-1.5 sm:gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
        >
          <PhoneCall className="w-3.5 h-3.5 shrink-0" />
          <span>Emergency SOS</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
          className={`md:hidden p-2 rounded-lg border transition-colors duration-150 cursor-pointer ${
            isDarkSurface
              ? 'border-white/25 text-white hover:bg-white/10'
              : 'border-slate-300 text-slate-800 hover:bg-slate-100'
          }`}
        >
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden absolute top-[60px] inset-x-0 border-b border-slate-200 bg-white text-slate-900 shadow-xl p-4 space-y-1.5 z-50">
          <Link
            to="/"
            className={`block px-3 py-2 rounded-md text-xs font-medium transition-colors ${
              location.pathname === '/' ? 'bg-blue-50 text-[#1E4B8F] font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            Home
          </Link>
          <Link
            to="/map"
            className={`block px-3 py-2 rounded-md text-xs font-medium transition-colors ${
              location.pathname === '/map' ? 'bg-blue-50 text-[#1E4B8F] font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            Safe Routes
          </Link>
          <Link
            to="/map?report=1"
            className="block px-3 py-2 rounded-md text-xs font-medium hover:bg-slate-100 transition-colors"
          >
            Report a Street Hazard
          </Link>
          <div className="pt-2 mt-2 border-t border-slate-200 flex flex-wrap gap-4 px-3 text-xs text-slate-600">
            <Link to="/terms" className="hover:underline">
              Terms and Conditions
            </Link>
            <Link to="/privacy" className="hover:underline">
              Privacy Policy
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
