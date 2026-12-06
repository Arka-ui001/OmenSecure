import React from 'react';
import { Link } from 'react-router-dom';
import { FileText, ArrowLeft } from 'lucide-react';

export default function TermsPage() {
  return (
    <div className="bg-[#F7F7F5] text-slate-900 flex-1 py-12 px-6">
      <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-lg p-8 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-blue-50 text-[#1E4B8F] flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-slate-900">Terms and Conditions</h1>
              <p className="text-xs font-normal text-slate-500">OMEN SECURE Urban Safety Intelligence Platform</p>
            </div>
          </div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>

        <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">1. System Scope and Purpose</h2>
            <p>
              OMEN SECURE provides comparative geospatial risk evaluations and routing recommendations within Durgapur municipal boundaries using OpenStreetMap road network data and official West Bengal National Crime Records Bureau (NCRB 2023 Table 3A.2) baseline metrics.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">2. Emergency Protocol Notice</h2>
            <p>
              This platform is an analytical decision-support tool and does not replace national emergency response systems. In immediate physical danger, users must dial 112 (National Emergency Helpline / West Bengal ERSS), 102 (Ambulance), or 1091 (Women Helpline) directly.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">3. Community Incident Submissions</h2>
            <p>
              All reported safety observations and hazard pins enter an administrative verification queue prior to influencing HDBSCAN hotspot clustering or route risk weighting. Submitting fraudulent or defamatory reports is prohibited.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">4. Routing Advisory</h2>
            <p>
              Route risk indexes are statistical estimates derived from road classifications, emergency facility proximity, commercial POI density, and street lighting metadata. Physical street conditions may vary dynamically.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
