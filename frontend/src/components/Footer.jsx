import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, PhoneCall } from 'lucide-react';
import { useReveal } from '../hooks/useReveal';

export default function Footer({ onTriggerSOS }) {
  const [footerRef, footerRevealed] = useReveal({ threshold: 0.04, rootMargin: '0px 0px -16px 0px' });

  return (
    <footer
      ref={footerRef}
      className="relative bg-[#0B1936] text-slate-200 border-t border-[#1D3566] shrink-0 font-sans overflow-hidden"
    >
      {/* Subtle Flowing Ribbon Accent Inspired by the Hero Artwork */}
      <div className="w-full overflow-hidden leading-none" aria-hidden="true">
        <svg
          viewBox="0 0 1440 24"
          className="w-full h-4 sm:h-5 block"
          preserveAspectRatio="none"
          fill="none"
        >
          <path
            d="M0 14C280 2 520 22 860 10C1100 2 1280 18 1440 8"
            stroke="#2563EB"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          <path
            d="M0 19C360 22 680 4 1040 16C1220 22 1350 14 1440 16"
            stroke="#93C5FD"
            strokeOpacity="0.2"
            strokeWidth="1"
          />
        </svg>
      </div>

      <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 pt-12 pb-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
          {/* 1. Prominent Brand Area */}
          <div
            className={`sm:col-span-2 lg:col-span-5 space-y-4 lg:pr-10 reveal-up ${
              footerRevealed ? 'is-revealed' : ''
            }`}
          >
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400 rounded-md"
            >
              <ShieldCheck className="w-6 h-6 text-blue-300" strokeWidth={2.2} />
              <span className="text-[18px] tracking-tight text-white">
                <span className="font-bold">OMEN</span>
                <span className="font-light ml-1 text-slate-300">SECURE</span>
              </span>
            </Link>
            <p className="text-sm font-normal text-slate-300 leading-[1.7] max-w-sm">
              Helping women move through their cities with greater confidence, awareness, and access to safety support.
            </p>
          </div>

          {/* 2. Navigation Area */}
          <div
            className={`lg:col-span-2 space-y-4 reveal-up reveal-delay-1 ${
              footerRevealed ? 'is-revealed' : ''
            }`}
          >
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
              Navigation
            </h4>
            <ul className="space-y-2.5 text-[13.5px] font-normal text-slate-300">
              <li>
                <Link to="/" className="hover:text-white transition-colors">
                  Home
                </Link>
              </li>
              <li>
                <a href="/#safety-tools" className="hover:text-white transition-colors">
                  Safety Tools
                </a>
              </li>
              <li>
                <Link to="/map" className="hover:text-white transition-colors">
                  Safe Routes
                </Link>
              </li>
              <li>
                <a href="/#safety-resources" className="hover:text-white transition-colors">
                  Resources
                </a>
              </li>
            </ul>
          </div>

          {/* 3. Safety Resources Area */}
          <div
            className={`lg:col-span-3 space-y-4 reveal-up reveal-delay-2 ${
              footerRevealed ? 'is-revealed' : ''
            }`}
          >
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
              Safety Resources
            </h4>
            <ul className="space-y-2.5 text-[13.5px] font-normal text-slate-300">
              <li>
                <a href="tel:112" className="hover:text-white transition-colors">
                  Emergency Helpline: 112 (Police)
                </a>
              </li>
              <li>
                <a href="tel:102" className="hover:text-white transition-colors">
                  Medical Assistance: 102 (Ambulance)
                </a>
              </li>
              <li>
                <a href="tel:1091" className="hover:text-white transition-colors">
                  Women Helpline: 1091
                </a>
              </li>
              {onTriggerSOS && (
                <li className="pt-1">
                  <button
                    type="button"
                    onClick={onTriggerSOS}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400 rounded-xs"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>Open Emergency SOS</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* 4. Legal Area */}
          <div
            className={`lg:col-span-2 space-y-4 reveal-up reveal-delay-3 ${
              footerRevealed ? 'is-revealed' : ''
            }`}
          >
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
              Legal
            </h4>
            <ul className="space-y-2.5 text-[13.5px] font-normal text-slate-300">
              <li>
                <Link to="/terms" className="hover:text-white transition-colors">
                  Terms and Conditions
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-white transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/admin" className="hover:text-white transition-colors">
                  Admin Portal
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Divider & Copyright Row */}
        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <p>&copy; 2026 OMEN SECURE. All rights reserved.</p>
          <p>Durgapur Urban Women Safety Platform</p>
        </div>
      </div>
    </footer>
  );
}
