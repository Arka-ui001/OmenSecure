import React from 'react';
import { PhoneCall, AlertTriangle, X, CheckCircle2, XCircle } from 'lucide-react';

export default function SOSModal({
  open,
  onClose,
  coords = null,
  escalationResult = null,
}) {
  if (!open) return null;

  const notifications = escalationResult?.notifications || [];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-900 border-2 border-red-600 rounded-lg p-6 shadow-2xl space-y-4 text-slate-100">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-red-600 flex items-center justify-center text-white">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold uppercase tracking-wider text-white">
                Emergency Assistance
              </h3>
              <p className="text-[11px] text-red-300">
                {escalationResult
                  ? `Journey escalation state: ${escalationResult.incident_status || 'ESCALATING'}`
                  : 'Direct device emergency dialing and location reference.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 cursor-pointer"
            aria-label="Close SOS modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-md bg-slate-950 border border-slate-800 text-xs space-y-1.5">
          <div className="text-[11px] text-slate-300 font-mono">
            {coords
              ? `Latest GPS: ${coords.lat.toFixed(6)}, ${coords.lon.toFixed(6)}`
              : 'Live GPS not yet acquired in this modal. Use Safe Routes monitoring or dial directly below.'}
          </div>
        </div>

        {notifications.length > 0 && (
          <div className="space-y-1.5 text-xs">
            <div className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
              Notification Dispatch Results:
            </div>
            {notifications.map((n) => {
              const ok = n.status === 'ACCEPTED' || n.status === 'DELIVERED';
              return (
                <div
                  key={n.id || `${n.channel}-${n.recipient}`}
                  className="p-2.5 rounded-md bg-slate-950 border border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white">
                      {n.channel}: {n.recipient}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded ${
                        ok
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : n.status === 'DEVICE_ACTION_REQUIRED'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                      {n.status}
                    </span>
                  </div>
                  {n.error_detail && (
                    <div className="text-[11px] text-slate-400 flex items-start gap-1">
                      <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                      <span>{n.error_detail}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-2 text-xs">
          <div className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
            Authorize Device Emergency Call:
          </div>

          <div className="p-2.5 rounded-md bg-slate-950 border border-slate-800 flex justify-between items-center">
            <div>
              <div className="font-semibold text-white">National Emergency / Police</div>
              <div className="text-[11px] text-slate-400">ERSS West Bengal</div>
            </div>
            <a
              href="tel:112"
              className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-500 font-bold text-white text-xs transition"
            >
              Call 112
            </a>
          </div>

          <div className="p-2.5 rounded-md bg-slate-950 border border-slate-800 flex justify-between items-center">
            <div>
              <div className="font-semibold text-white">Medical Ambulance</div>
              <div className="text-[11px] text-slate-400">Emergency Medical Response</div>
            </div>
            <a
              href="tel:102"
              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 font-bold text-white text-xs transition"
            >
              Call 102
            </a>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2 rounded-md bg-slate-800 hover:bg-slate-700 font-medium text-xs text-slate-200 border border-slate-700 transition cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
}
