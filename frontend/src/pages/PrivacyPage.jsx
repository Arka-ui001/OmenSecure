import React from 'react';
import { Link } from 'react-router-dom';
import { Shield, ArrowLeft } from 'lucide-react';

export default function PrivacyPage() {
  return (
    <div className="bg-[#F7F7F5] text-slate-900 flex-1 py-12 px-6">
      <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-lg p-8 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-blue-50 text-[#1E4B8F] flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-slate-900">Privacy Policy</h1>
              <p className="text-xs font-normal text-slate-500">OMEN SECURE Data Handling and DPDP Alignment</p>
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
            <h2 className="font-bold text-slate-900">1. Location Processing and Retention</h2>
            <p>
              Route previews use coordinates to calculate a road route. During an explicitly started journey, the server stores timestamped GPS readings for the configured retention period (default 30 days). Background collection in the native app requires device permission and can be interrupted by the operating system.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">2. Incident Reporting</h2>
            <p>
              Hazard reports store category, coordinates, timestamp, description and the authenticated submitter ID so users can view their own report status. Public validated-area alerts exclude account IDs. Authorized administrators review reports; do not include unnecessary personal information.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">3. Zero Commercial Data Sharing</h2>
            <p>
              Location telemetry is never monetized, sold, or shared with advertising networks. Emergency coordinate dispatch is triggered solely upon explicit user-initiated SOS or unacknowledged route deviation events.
            </p>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-slate-900">4. External Services and User Control</h2>
            <p>
              SMS and voice gateways process alert contents and contact numbers; map providers process displayed map locations. Push registrations are used for device alerts. Private live links grant location access until expiry or incident closure; do not forward them. Completing or cancelling a journey revokes sharing, but already-sent messages cannot be recalled. No legal compliance certification or guaranteed emergency response is claimed.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
