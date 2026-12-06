import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, AlertTriangle } from 'lucide-react';

export default function HeroSection() {
  return (
    <section className="relative bg-[#FCFCFA] overflow-x-clip">
      {/* Top Headline, Supporting Copy & Action Buttons */}
      <div className="max-w-4xl mx-auto px-5 sm:px-6 pt-6 sm:pt-8 pb-3 text-center relative z-20">
        <h1 className="hero-anim-headline font-playfair text-[32px] sm:text-5xl lg:text-[52px] font-bold tracking-tight leading-[1.08] text-[#0F1E3D]">
          Let her dreams be limitless,
          <span className="block text-[#1E4B8F] mt-1">not her fears.</span>
        </h1>

        <p className="hero-anim-sub mt-4 max-w-[600px] mx-auto font-sans text-[15px] sm:text-base font-normal text-slate-600 leading-[1.6] tracking-[-0.01em]">
          Find safer routes, access emergency support, and help make streets safer for everyone.
        </p>

        <div className="hero-anim-cta mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 max-w-md sm:max-w-none mx-auto">
          <Link
            to="/map"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 h-11 rounded-lg bg-[#1E4B8F] hover:bg-[#173A70] text-white font-sans text-sm font-semibold tracking-[-0.01em] shadow-sm hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4B8F]"
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span>Find a Safe Route</span>
          </Link>
          <Link
            to="/map?report=1"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 h-11 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 hover:border-slate-400 font-sans text-sm font-medium tracking-[-0.01em] shadow-xs transition-all duration-200 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4B8F]"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Report a Street Hazard</span>
          </Link>
        </div>
      </div>

      {/* Full-width Artwork centered beneath CTA buttons with gentle bottom transition */}
      <div className="hero-anim-art relative w-full mt-3 sm:mt-4 pointer-events-none">
        <img
          src="/hero-art-wide.jpg"
          alt="Diverse women looking upward in front of a globe with flowing blue and cream ribbons"
          className="w-full min-h-[220px] sm:min-h-0 h-auto max-h-[440px] object-cover object-[50%_25%] block select-none"
        />
        {/* Subtle bottom transition blending smoothly into the #F7F7F5 section below */}
        <div
          className="absolute inset-x-0 bottom-0 h-10 sm:h-12 pointer-events-none"
          style={{
            background: 'linear-gradient(to bottom, rgba(247,247,245,0) 0%, #F7F7F5 100%)',
          }}
        />
      </div>
    </section>
  );
}
