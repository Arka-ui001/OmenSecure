import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Inbox,
  Clock,
  CheckCircle2,
  Crosshair,
  ShieldAlert,
  Scale,
  Activity,
  FlaskConical,
  ListChecks,
} from 'lucide-react';

const DURGAPUR_CENTER = [23.5204, 87.3119];

export default function AdminPage() {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const reportMarkersRef = useRef(null);
  const hotspotCirclesRef = useRef(null);

  const [reports, setReports] = useState([]);
  const [hotspots, setHotspots] = useState([]);
  const [filter, setFilter] = useState('all');
  const [anomalyInfo, setAnomalyInfo] = useState({
    status: 'Normal',
    message: 'Median Absolute Deviation (MAD) monitoring within normal variance threshold across municipal sectors.',
    flagged: false,
  });

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, { zoomControl: false }).setView(DURGAPUR_CENTER, 12);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);

    reportMarkersRef.current = L.layerGroup().addTo(map);
    hotspotCirclesRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    fetchAdminData();
    const timer = setInterval(fetchAdminData, 6000);

    return () => {
      clearInterval(timer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  async function fetchAdminData() {
    try {
      const [repRes, hotRes] = await Promise.all([
        fetch('/reports'),
        fetch('/hotspots?min_cluster_size=2'),
      ]);
      if (repRes.ok) {
        const repData = await repRes.json();
        setReports(repData);
        renderMarkers(repData);
      }
      if (hotRes.ok) {
        const hotData = await hotRes.json();
        setHotspots(hotData.hotspots || []);
        renderHotspots(hotData.hotspots || []);
      }
    } catch (err) {
      console.error('Admin fetch error:', err);
    }
  }

  function renderMarkers(repData) {
    if (!reportMarkersRef.current) return;
    reportMarkersRef.current.clearLayers();
    repData.forEach((r) => {
      let pinColor = '#f59e0b';
      if (r.status === 'Validated') pinColor = '#10b981';
      else if (r.status === 'Rejected' || r.status === 'Flagged') pinColor = '#ef4444';

      L.circleMarker([r.lat, r.lon], {
        radius: 6,
        fillColor: pinColor,
        color: '#ffffff',
        weight: 1.5,
        opacity: 1,
        fillOpacity: 0.9,
      })
        .bindPopup(
          `<div class="text-xs font-sans text-slate-900">
            <b>${r.category}</b> (${r.status})<br/>
            ${r.description}<br/>
            <span class="text-slate-500">${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}</span>
          </div>`
        )
        .addTo(reportMarkersRef.current);
    });
  }

  function renderHotspots(hotData) {
    if (!hotspotCirclesRef.current) return;
    hotspotCirclesRef.current.clearLayers();
    hotData.forEach((h) => {
      L.circle([h.center_lat, h.center_lon], {
        radius: 400,
        color: '#ef4444',
        fillColor: '#ef4444',
        fillOpacity: 0.25,
        weight: 2,
        dashArray: '4, 4',
      })
        .bindPopup(
          `<div class="text-xs font-sans text-slate-900">
            <b>Crime Hotspot #${h.cluster_id}</b><br/>
            ${h.incident_count} validated incidents<br/>
            Categories: ${h.categories.join(', ')}
          </div>`
        )
        .addTo(hotspotCirclesRef.current);
    });
  }

  async function updateStatus(id, status) {
    try {
      const res = await fetch(`/reports/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) fetchAdminData();
    } catch (err) {
      console.error('Status update failed:', err);
    }
  }

  async function runAnomalyCheck() {
    const counts = [4, 5, 3, 4, 4, 18, 5];
    try {
      const res = await fetch('/anomalies/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counts, threshold: 2.5 }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.anomalies.length > 0) {
          setAnomalyInfo({
            status: `${data.anomalies.length} Flagged`,
            message: `Statistical surge detected on timeline slice ${data.anomalies[0].index} (Modified Z-Score: ${data.anomalies[0].modified_z}).`,
            flagged: true,
          });
        }
      }
    } catch (err) {
      console.error('Anomaly check failed:', err);
    }
  }

  async function seedSampleReports() {
    const samples = [
      { category: 'Poor / Broken Street Lighting', lat: 23.538, lon: 87.299, description: 'Unlit section near City Centre perimeter with defective street lamps.' },
      { category: 'Eve Teasing / Verbal Harassment', lat: 23.539, lon: 87.3, description: 'Group harassing pedestrians near the bus depot transit path.' },
      { category: 'Stalking / Following', lat: 23.5375, lon: 87.2985, description: 'Suspicious individual tailing pedestrians toward residential sector.' },
      { category: 'Unsafe Crowd / Drinking in Public', lat: 23.504, lon: 87.319, description: 'Public drinking and aggressive behavior near Station underpass.' },
      { category: 'Deserted / Isolated Stretch', lat: 23.518, lon: 87.33, description: 'Isolated road section after 8 PM with zero active commercial frontage.' },
    ];
    for (const s of samples) {
      await fetch('/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(s),
      });
    }
    fetchAdminData();
  }

  const pendingCount = reports.filter((r) => r.status === 'Pending').length;
  const validatedCount = reports.filter((r) => r.status === 'Validated').length;
  const filtered = filter === 'all' ? reports : reports.filter((r) => r.status === filter);

  return (
    <div className="bg-slate-950 text-slate-100 flex-1">
      <div className="max-w-7xl mx-auto p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-white">Administrative Intelligence Dashboard</h1>
            <p className="text-xs text-slate-400">
              Jurisdiction: Durgapur, West Bengal (NCRB 2023 Table 3A.2 Baseline)
            </p>
          </div>
          <button
            onClick={seedSampleReports}
            className="px-3.5 py-2 rounded-md bg-[#1E4B8F] hover:bg-blue-700 text-xs font-semibold text-white flex items-center gap-2 self-start sm:self-auto transition cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Seed Verification Incidents</span>
          </button>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="p-4 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Total Reports</div>
              <div className="text-2xl font-bold text-white mt-1">{reports.length}</div>
            </div>
            <div className="w-9 h-9 rounded-md bg-slate-800 flex items-center justify-center text-slate-300">
              <Inbox className="w-4 h-4" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-900 border border-amber-500/30 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-amber-400 uppercase tracking-wider font-semibold">Pending Review</div>
              <div className="text-2xl font-bold text-amber-400 mt-1">{pendingCount}</div>
            </div>
            <div className="w-9 h-9 rounded-md bg-amber-500/10 flex items-center justify-center text-amber-400">
              <Clock className="w-4 h-4" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-900 border border-emerald-500/30 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-emerald-400 uppercase tracking-wider font-semibold">Validated</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{validatedCount}</div>
            </div>
            <div className="w-9 h-9 rounded-md bg-emerald-500/10 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-900 border border-blue-500/30 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-blue-400 uppercase tracking-wider font-semibold">HDBSCAN Clusters</div>
              <div className="text-2xl font-bold text-blue-400 mt-1">{hotspots.length}</div>
            </div>
            <div className="w-9 h-9 rounded-md bg-blue-500/10 flex items-center justify-center text-blue-400">
              <Crosshair className="w-4 h-4" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Surveillance State</div>
              <div className={`text-base font-semibold mt-1 ${anomalyInfo.flagged ? 'text-red-400' : 'text-emerald-400'}`}>
                {anomalyInfo.status}
              </div>
            </div>
            <div className="w-9 h-9 rounded-md bg-slate-800 flex items-center justify-center text-slate-300">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Map & Baseline */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 p-5 rounded-lg bg-slate-900 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider">
                Durgapur Incident Surveillance & Hotspot Radar
              </h2>
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" /> Pending
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" /> Validated
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" /> Rejected/Flagged
                </span>
              </div>
            </div>
            <div ref={mapContainerRef} className="w-full h-96 rounded-md z-10" />
          </div>

          <div className="p-5 rounded-lg bg-slate-900 border border-slate-800 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <h2 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                  <Scale className="w-4 h-4 text-blue-400" /> NCRB 2023 Baseline
                </h2>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  West Bengal
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Official state-level rates (Table 3A.2) preserved without speculative street-level fabrication.
              </p>

              <div className="space-y-1.5 text-xs">
                <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between">
                  <span className="text-slate-400">Total Crime Against Women</span>
                  <span className="font-semibold text-slate-200">71.3 / 100k</span>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between">
                  <span className="text-slate-400">Assault on Modesty (Sec 354)</span>
                  <span className="font-semibold text-amber-400">12.2 / 100k</span>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between">
                  <span className="text-slate-400">Kidnapping & Abduction (Sec 363)</span>
                  <span className="font-semibold text-blue-400">13.5 / 100k</span>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between">
                  <span className="text-slate-400">Rape (Sec 376)</span>
                  <span className="font-semibold text-red-400">2.3 / 100k</span>
                </div>
              </div>
            </div>

            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-xs font-medium text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-blue-400" /> Statistical Anomaly Radar (MAD)
                </span>
                <button
                  onClick={runAnomalyCheck}
                  className="px-2.5 py-1 rounded bg-[#1E4B8F] hover:bg-blue-700 text-white text-[10px] font-semibold transition cursor-pointer"
                >
                  Run Audit
                </button>
              </div>
              <div className={`text-[11px] ${anomalyInfo.flagged ? 'text-red-400 font-medium' : 'text-slate-400'}`}>
                {anomalyInfo.message}
              </div>
            </div>
          </div>
        </div>

        {/* Review Queue Table */}
        <div className="p-6 rounded-lg bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-blue-400" /> Municipal Incident Verification Queue
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Only <b>Validated</b> incident reports feed into HDBSCAN clustering and street-level risk weighting.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {['all', 'Pending', 'Validated', 'Rejected'].map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 rounded font-medium transition cursor-pointer ${
                    filter === f
                      ? 'bg-[#1E4B8F] text-white'
                      : 'bg-slate-800 text-slate-300 hover:text-white border border-slate-700'
                  }`}
                >
                  {f === 'all' ? 'All' : f}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded border border-slate-800">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th className="p-3">Category</th>
                  <th className="p-3">Coordinates</th>
                  <th className="p-3">Observed Context</th>
                  <th className="p-3">Timestamp</th>
                  <th className="p-3">State</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-slate-900/60">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500">
                      Queue is currently empty for filter "{filter}".
                    </td>
                  </tr>
                ) : (
                  filtered.map((r) => {
                    let badgeClass = 'bg-amber-500/20 text-amber-400 border-amber-500/30';
                    if (r.status === 'Validated') badgeClass = 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
                    else if (r.status === 'Rejected' || r.status === 'Flagged') badgeClass = 'bg-red-500/20 text-red-400 border-red-500/30';
                    else if (r.status === 'Duplicate') badgeClass = 'bg-slate-800 text-slate-400 border-slate-700';

                    return (
                      <tr key={r.id} className="hover:bg-slate-900/80 transition">
                        <td className="p-3 font-medium text-white">{r.category}</td>
                        <td className="p-3 font-mono text-[11px] text-slate-400">
                          {r.lat.toFixed(4)}, {r.lon.toFixed(4)}
                        </td>
                        <td className="p-3 max-w-xs truncate text-slate-300" title={r.description}>
                          {r.description}
                        </td>
                        <td className="p-3 text-slate-400 text-[11px]">
                          {new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${badgeClass}`}>
                            {r.status}
                          </span>
                        </td>
                        <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => updateStatus(r.id, 'Validated')}
                            className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-[10px] font-medium transition cursor-pointer"
                          >
                            Validate
                          </button>
                          <button
                            onClick={() => updateStatus(r.id, 'Duplicate')}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px] font-medium transition cursor-pointer"
                          >
                            Duplicate
                          </button>
                          <button
                            onClick={() => updateStatus(r.id, 'Rejected')}
                            className="px-2 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/30 text-[10px] font-medium transition cursor-pointer"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
