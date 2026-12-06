import React from 'react';
import { Link } from 'react-router-dom';
import {
  Navigation,
  ShieldCheck,
  PhoneCall,
  MapPin,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import HeroSection from '../components/HeroSection';
import { useReveal } from '../hooks/useReveal';

export default function HomePage({ onTriggerSOS }) {
  const [introRef, introRevealed] = useReveal();
  const [f1Ref, f1Revealed] = useReveal();
  const [f2Ref, f2Revealed] = useReveal();
  const [f3Ref, f3Revealed] = useReveal();
  const [f4Ref, f4Revealed] = useReveal();
  const [actionsRef, actionsRevealed] = useReveal();

  return (
    <div className="bg-[#F7F7F5] text-slate-900 font-sans overflow-x-clip">
      <HeroSection />

      {/* Editorial Feature Section */}
      <section id="safety-tools" className="pt-16 sm:pt-24 pb-12 sm:pb-16">
        {/* Section Intro */}
        <div
          ref={introRef}
          className={`max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 reveal-up ${
            introRevealed ? 'is-revealed' : ''
          }`}
        >
          <div className="max-w-2xl">
            <div className="mb-5 flex items-center gap-3" aria-hidden="true">
              <svg viewBox="0 0 120 12" className="w-24 h-3 text-[#1E4B8F]" fill="none">
                <path
                  d="M1 8.5C28 2 52 11 82 5.5C98 2.5 110 4 119 6.5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
              <span className="h-px w-12 bg-slate-300" />
            </div>

            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] leading-[1.14] text-[#0F1E3D]">
              How We Help You Travel Safely
            </h2>
            <p className="mt-4 text-base font-normal text-slate-600 leading-[1.65] tracking-[-0.01em]">
              Whether you are commuting late from work, walking back from campus, or travelling across Durgapur, OMEN SECURE helps you plan safer routes and stay connected to help when it matters.
            </p>
          </div>
        </div>

        {/* FEATURE 01: Safer Route Choices (Spacious Primary Horizontal Split) */}
        <div ref={f1Ref} className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 mt-12 sm:mt-16">
          <div className={`bg-white border border-slate-200/90 hover:border-[#1E4B8F]/45 omen-card-hover rounded-lg p-6 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center reveal-up ${f1Revealed ? 'is-revealed' : ''}`}>
            {/* Left Copy */}
            <div
              className={`lg:col-span-5 space-y-5 reveal-up ${f1Revealed ? 'is-revealed' : ''}`}
            >
              <div className="inline-flex items-center gap-2.5 text-xs font-medium tracking-wider text-[#1E4B8F] uppercase">
                <Navigation className="w-4 h-4" strokeWidth={1.75} />
                <span>01 / Route Guidance</span>
              </div>
              <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#0F1E3D]">
                Safer Route Choices
              </h3>
              <p className="text-[15px] font-normal text-slate-600 leading-[1.65]">
                Compare your fastest route against a safer option that favors lit main roads, active neighborhoods, and nearby police or hospital access.
              </p>
              <div className="pt-1">
                <Link
                  to="/map"
                  className="group inline-flex items-center gap-2 text-sm font-semibold text-[#1E4B8F] hover:text-[#0F1E3D] transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs"
                >
                  <span>Compare Routes</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform duration-150" />
                </Link>
              </div>
            </div>

            {/* Right Custom Route Map Visual (Gentle slide-in + route path draw) */}
            <div
              className={`lg:col-span-7 reveal-right reveal-delay-1 ${
                f1Revealed ? 'is-revealed' : ''
              }`}
            >
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFD] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500 pb-2 border-b border-slate-200/80">
                  <span className="font-medium text-[#0F1E3D]">Route Comparison Overview</span>
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-slate-400 inline-block" />
                      <span>Shortest Path</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#1E4B8F]">
                      <span className="w-3 h-0.5 bg-[#1E4B8F] inline-block" />
                      <span>Lit Corridor</span>
                    </span>
                  </div>
                </div>

                <div className="relative rounded-md bg-white border border-slate-200/80 overflow-hidden">
                  <svg
                    viewBox="0 0 560 270"
                    className="w-full h-auto block"
                    role="img"
                    aria-label="Stylized route comparison map showing shortest path versus recommended lit corridor passing safety landmarks"
                  >
                    {/* Subtle street grid */}
                    <g stroke="#E2E8F0" strokeWidth="1">
                      <line x1="0" y1="65" x2="560" y2="65" />
                      <line x1="0" y1="135" x2="560" y2="135" />
                      <line x1="0" y1="205" x2="560" y2="205" />
                      <line x1="115" y1="0" x2="115" y2="270" />
                      <line x1="275" y1="0" x2="275" y2="270" />
                      <line x1="435" y1="0" x2="435" y2="270" />
                    </g>

                    {/* Secondary diagonal streets */}
                    <path
                      d="M 35 235 L 220 35 M 310 250 L 515 45"
                      stroke="#EDF2F7"
                      strokeWidth="5"
                      fill="none"
                    />

                    {/* Shortest unlit shortcut (muted dashed) */}
                    <path
                      d="M 85 200 C 165 130, 320 95, 475 75"
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth="2.5"
                      strokeDasharray="6 6"
                    />

                    {/* Recommended illuminated main corridor (draws smoothly on reveal) */}
                    <path
                      d="M 85 200 C 145 215, 225 205, 275 180 C 345 145, 410 135, 475 75"
                      fill="none"
                      stroke="#1E4B8F"
                      strokeWidth="4"
                      strokeLinecap="round"
                      className="route-line-draw"
                    />

                    {/* Landmarks along safer corridor */}
                    <g>
                      <circle cx="200" cy="204" r="6" fill="#FFFFFF" stroke="#1E4B8F" strokeWidth="2" />
                      <rect
                        x="162"
                        y="218"
                        width="76"
                        height="20"
                        rx="4"
                        fill="#EFF5FC"
                        stroke="#CBD5E1"
                        strokeWidth="1"
                      />
                      <text x="200" y="231" textAnchor="middle" fontSize="10" fontWeight="500" fill="#0F1E3D">
                        Police Post
                      </text>
                    </g>

                    <g>
                      <circle cx="365" cy="142" r="6" fill="#FFFFFF" stroke="#1E4B8F" strokeWidth="2" />
                      <rect
                        x="330"
                        y="156"
                        width="70"
                        height="20"
                        rx="4"
                        fill="#EFF5FC"
                        stroke="#CBD5E1"
                        strokeWidth="1"
                      />
                      <text x="365" y="169" textAnchor="middle" fontSize="10" fontWeight="500" fill="#0F1E3D">
                        Hospital
                      </text>
                    </g>

                    {/* Origin & Destination Markers */}
                    <g>
                      <circle cx="85" cy="200" r="8" fill="#0F1E3D" />
                      <circle cx="85" cy="200" r="3" fill="#FFFFFF" />
                      <text x="85" y="182" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0F1E3D">
                        Origin
                      </text>
                    </g>

                    <g>
                      <circle cx="475" cy="75" r="8" fill="#1E4B8F" />
                      <circle cx="475" cy="75" r="3" fill="#FFFFFF" />
                      <text x="475" y="56" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0F1E3D">
                        Destination
                      </text>
                    </g>
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* FEATURE 02: Live Journey Check-Ins (Alternating: Visual Left, Text Right) */}
        <div ref={f2Ref} className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 mt-14 sm:mt-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center">
            {/* Left Minimal Route Timeline Visual (Progressive Step Reveal) */}
            <div
              className={`lg:col-span-6 order-2 lg:order-1 reveal-left ${
                f2Revealed ? 'is-revealed' : ''
              }`}
            >
              <div className="bg-white border border-slate-200/90 hover:border-[#1E4B8F]/45 omen-card-hover rounded-lg p-6 sm:p-8 space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                  <span className="text-xs font-semibold text-[#0F1E3D] tracking-[-0.01em]">
                    Trip Check-In Flow
                  </span>
                  <span className="text-[11px] font-medium text-[#1E4B8F] bg-[#EFF5FC] px-2.5 py-0.5 rounded">
                    Active Monitoring
                  </span>
                </div>

                {/* Vertical Timeline */}
                <div className="relative pl-6 space-y-5 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                  <div className="relative timeline-step">
                    <span className="absolute -left-6 top-0.5 w-[18px] h-[18px] rounded-md bg-[#EFF5FC] border border-[#1E4B8F]/40 flex items-center justify-center">
                      <CheckCircle2 className="w-3 h-3 text-[#1E4B8F]" />
                    </span>
                    <div className="text-xs font-semibold text-[#0F1E3D]">Departure Confirmed</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Selected route segments loaded into trip monitor.
                    </p>
                  </div>

                  <div className="relative timeline-step">
                    <span className="absolute -left-6 top-0.5 w-[18px] h-[18px] rounded-md bg-[#EFF5FC] border border-[#1E4B8F]/40 flex items-center justify-center">
                      <CheckCircle2 className="w-3 h-3 text-[#1E4B8F]" />
                    </span>
                    <div className="text-xs font-semibold text-[#0F1E3D]">Segment Progress</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Monitors alignment along planned road segments.
                    </p>
                  </div>

                  <div className="relative timeline-step">
                    <span className="absolute -left-6 top-0.5 w-[18px] h-[18px] rounded-md bg-amber-50 border border-amber-300 flex items-center justify-center">
                      <AlertTriangle className="w-3 h-3 text-amber-600" />
                    </span>
                    <div className="text-xs font-semibold text-[#0F1E3D]">Route Deviation Prompt</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Checks if you are okay and offers one-tap confirmation or SOS.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <span className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700">
                        I Am Safe
                      </span>
                      <span className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700">
                        Continue Route
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Copy */}
            <div
              className={`lg:col-span-6 order-1 lg:order-2 space-y-5 lg:pl-4 reveal-up reveal-delay-1 ${
                f2Revealed ? 'is-revealed' : ''
              }`}
            >
              <div className="inline-flex items-center gap-2.5 text-xs font-medium tracking-wider text-[#1E4B8F] uppercase">
                <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
                <span>02 / Trip Monitoring</span>
              </div>
              <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#0F1E3D]">
                Live Journey Check-Ins
              </h3>
              <p className="text-[15px] font-normal text-slate-600 leading-[1.65]">
                Track your trip segment by segment. If your path changes unexpectedly, the app checks if you are okay and notifies your family if needed.
              </p>
              <div className="pt-1">
                <Link
                  to="/map"
                  className="group inline-flex items-center gap-2 text-sm font-semibold text-[#1E4B8F] hover:text-[#0F1E3D] transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs"
                >
                  <span>Start Journey Monitoring</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform duration-150" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURE 03: One-Tap Emergency SOS (Calm Light-Blue Band) */}
      <section ref={f3Ref} className="bg-[#EEF4FB] border-y border-[#D6E4F4] py-14 sm:py-20 font-sans">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Copy (Always immediately clickable) */}
          <div className={`lg:col-span-6 space-y-5 reveal-up ${f3Revealed ? 'is-revealed' : ''}`}>
            <div className="inline-flex items-center gap-2.5 text-xs font-medium tracking-wider text-[#1E4B8F] uppercase">
              <PhoneCall className="w-4 h-4" strokeWidth={1.75} />
              <span>03 / Immediate Assistance</span>
            </div>
            <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#0F1E3D]">
              One-Tap Emergency SOS
            </h3>
            <p className="text-[15px] font-normal text-slate-600 leading-[1.65]">
              Send your live coordinates to trusted contacts immediately and dial emergency police (112) or medical assistance (102) without delay.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onTriggerSOS}
                className="group inline-flex items-center gap-2 text-sm font-semibold text-[#1E4B8F] hover:text-[#0F1E3D] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs"
              >
                <span>Open Emergency SOS</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform duration-150" />
              </button>
            </div>
          </div>

          {/* Right Calm Emergency Interface Visual (Subtle Scale + Opacity Reveal) */}
          <div
            className={`lg:col-span-6 reveal-scale reveal-delay-1 ${
              f3Revealed ? 'is-revealed' : ''
            }`}
          >
            <div className="bg-white border border-[#CFDEF0] hover:border-[#1E4B8F]/45 omen-card-hover rounded-lg p-6 sm:p-7 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-md bg-[#0F1E3D] text-white flex items-center justify-center">
                    <PhoneCall className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-semibold text-[#0F1E3D]">
                    Emergency Assistance Panel
                  </span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">Ready</span>
              </div>

              <div className="p-3.5 rounded-md bg-[#F8FAFD] border border-slate-200/80 space-y-1">
                <div className="text-xs font-semibold text-[#0F1E3D]">
                  Trusted Contacts Dispatch
                </div>
                <p className="text-xs text-slate-600">
                  Prepares your current location coordinates for immediate sharing when triggered.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-md border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#0F1E3D]">Police Helpline</div>
                    <div className="text-[11px] text-slate-500">Direct Dial</div>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-[#0F1E3D] text-white text-xs font-semibold">
                    112
                  </span>
                </div>

                <div className="p-3 rounded-md border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#0F1E3D]">Ambulance</div>
                    <div className="text-[11px] text-slate-500">Direct Dial</div>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-[#1E4B8F] text-white text-xs font-semibold">
                    102
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURE 04: Verified Area Alerts (Alternating: Visual Left, Text Right) */}
      <section ref={f4Ref} className="bg-[#FCFCFA] py-14 sm:py-20 font-sans">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center">
          {/* Left Map-Based Alert Visual (Gentle upward reveal) */}
          <div
            className={`lg:col-span-6 order-2 lg:order-1 reveal-up ${
              f4Revealed ? 'is-revealed' : ''
            }`}
          >
            <div className="rounded-lg border border-slate-200 hover:border-[#1E4B8F]/45 omen-card-hover bg-[#F8FAFD] p-4 sm:p-5 space-y-3">
              <div className="relative rounded-md bg-white border border-slate-200/80 overflow-hidden">
                <svg
                  viewBox="0 0 480 180"
                  className="w-full h-auto block"
                  role="img"
                  aria-label="Minimal map illustration showing location pins queued for review before updating route guidance"
                >
                  <g stroke="#E2E8F0" strokeWidth="1">
                    <line x1="0" y1="45" x2="480" y2="45" />
                    <line x1="0" y1="95" x2="480" y2="95" />
                    <line x1="0" y1="145" x2="480" y2="145" />
                    <line x1="95" y1="0" x2="95" y2="180" />
                    <line x1="235" y1="0" x2="235" y2="180" />
                    <line x1="375" y1="0" x2="375" y2="180" />
                  </g>
                  <path
                    d="M 40 145 C 140 115, 270 100, 440 50"
                    fill="none"
                    stroke="#1E4B8F"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <circle cx="170" cy="112" r="14" fill="#1E4B8F" opacity="0.12" />
                  <circle cx="170" cy="112" r="5.5" fill="#1E4B8F" stroke="#FFFFFF" strokeWidth="2" />
                  <circle cx="315" cy="84" r="14" fill="#D97706" opacity="0.14" />
                  <circle cx="315" cy="84" r="5.5" fill="#D97706" stroke="#FFFFFF" strokeWidth="2" />
                </svg>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-md bg-white border border-slate-200/90 space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1E3D]">
                    <MapPin className="w-3.5 h-3.5 text-[#1E4B8F]" />
                    <span>Pin Map Location</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Select coordinates and describe lighting or street conditions.
                  </p>
                </div>

                <div className="p-3 rounded-md bg-white border border-slate-200/90 space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1E3D]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#1E4B8F]" />
                    <span>Review Before Alert</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Submissions are checked before updating commuter guidance.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Copy */}
          <div
            className={`lg:col-span-6 order-1 lg:order-2 space-y-5 lg:pl-4 reveal-up reveal-delay-1 ${
              f4Revealed ? 'is-revealed' : ''
            }`}
          >
            <div className="inline-flex items-center gap-2.5 text-xs font-medium tracking-wider text-[#1E4B8F] uppercase">
              <MapPin className="w-4 h-4" strokeWidth={1.75} />
              <span>04 / Community Signals</span>
            </div>
            <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#0F1E3D]">
              Verified Area Alerts
            </h3>
            <p className="text-[15px] font-normal text-slate-600 leading-[1.65]">
              Report broken street lighting, deserted stretches, or unsafe spots on the map. Every report is reviewed before warning other commuters.
            </p>
            <div className="pt-1">
              <Link
                to="/map?report=1"
                className="group inline-flex items-center gap-2 text-sm font-semibold text-[#1E4B8F] hover:text-[#0F1E3D] transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4B8F] rounded-xs"
              >
                <span>Report a Location</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform duration-150" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Connected Two-Panel Action Section */}
      <section
        id="safety-resources"
        ref={actionsRef}
        className="bg-[#F7F7F5] border-t border-slate-200/90 py-14 sm:py-20 font-sans"
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden grid grid-cols-1 md:grid-cols-2 md:divide-x divide-y md:divide-y-0 divide-slate-200">
            {/* Primary Action Panel */}
            <div
              className={`group relative p-7 sm:p-10 flex flex-col justify-between gap-7 hover:bg-[#FAFBFD] hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 transition-all duration-200 reveal-up ${
                actionsRevealed ? 'is-revealed' : ''
              }`}
            >
              <div className="absolute top-0 inset-x-0 h-[3px] bg-[#1E4B8F]" aria-hidden="true" />
              <div className="space-y-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1E4B8F]">
                  Route Guidance
                </span>
                <h3 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F1E3D]">
                  Plan Your Next Trip
                </h3>
                <p className="text-sm font-normal text-slate-600 leading-[1.65]">
                  Check route safety for your departure time, view nearby police stations and hospitals across Durgapur, and start live journey monitoring.
                </p>
              </div>
              <div>
                <Link
                  to="/map"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 h-11 rounded-lg bg-[#1E4B8F] hover:bg-[#173A70] text-sm font-semibold tracking-[-0.01em] text-white shadow-xs hover:shadow-sm transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4B8F]"
                >
                  <span>Open Safe Route Map</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            {/* Community Contribution Panel */}
            <div
              className={`group relative p-7 sm:p-10 bg-[#FAFBFD] hover:bg-white hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 transition-all duration-200 flex flex-col justify-between gap-7 reveal-up reveal-delay-1 ${
                actionsRevealed ? 'is-revealed' : ''
              }`}
            >
              <div className="absolute top-0 inset-x-0 h-[3px] bg-slate-300 group-hover:bg-[#1E4B8F]/50 transition-colors duration-200" aria-hidden="true" />
              <div className="space-y-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Community Reporting
                </span>
                <h3 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F1E3D]">
                  Help Keep Your Community Informed
                </h3>
                <p className="text-sm font-normal text-slate-600 leading-[1.65]">
                  Noticed an unlit lane or an unsafe gathering near a transit stop? Pin the location on the map so our safety team can verify it and warn others.
                </p>
              </div>
              <div>
                <Link
                  to="/map?report=1"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 h-11 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 hover:border-slate-400 text-sm font-medium tracking-[-0.01em] text-slate-900 shadow-xs transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4B8F]"
                >
                  <span>Report an Unsafe Spot</span>
                  <ArrowRight className="w-4 h-4 text-slate-600" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
