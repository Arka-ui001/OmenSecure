import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import {
  Route,
  Layers,
  Users,
  Search,
  Zap,
  ShieldCheck,
  Navigation,
  AlertTriangle,
  Flag,
  CheckCircle2,
  X,
  Crosshair,
  LogIn,
  LogOut,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  apiFetch,
  clearAuthSession,
  getAuthToken,
  getStoredUser,
  saveAuthSession,
} from '../api/client';

function coordinates(value) {
  const parts = value.split(',').map((s) => Number(s.trim()));
  return parts.length === 2 && value.split(',').every((s) => s.trim()) &&
    parts.every(Number.isFinite) && Math.abs(parts[0]) <= 90 && Math.abs(parts[1]) <= 180 ? parts : null;
}

const DURGAPUR_CENTER = [23.5204, 87.3119];

const PRESETS = {
  city_centre: [23.535, 87.295],
  nit: [23.548, 87.293],
  station: [23.5015, 87.318],
  benachity: [23.549, 87.312],
  bidhannagar: [23.525, 87.335],
  muchipara: [23.508, 87.345],
};

export default function MapPage({ onTriggerSOS }) {
  const [searchParams] = useSearchParams();
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({
    h3: null,
    pois: null,
    hotspots: null,
    routes: null,
  });
  const userMarkerRef = useRef(null);
  const watchIdRef = useRef(null);
  const sseRef = useRef(null);
  const lastSentTimeRef = useRef(0);
  const adaptiveIntervalMsRef = useRef(5000);
  const lastPositionRef = useRef(null);
  const gpsPollRef = useRef(null);
  const sendingRef = useRef(false);
  const trailRef = useRef(null);
  const [startingJourney, setStartingJourney] = useState(false);
  const [readiness, setReadiness] = useState(null);
  const [checkReason, setCheckReason] = useState(null);
  const pendingSetupRef = useRef(false);
  const shownEscalationRef = useRef(null);

  // Auth state
  const [user, setUser] = useState(() => getStoredUser());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [authError, setAuthError] = useState('');

  // Tabs & Route Planning state
  const [activeTab, setActiveTab] = useState('journey');
  const [origin, setOrigin] = useState('');
  const [dest, setDest] = useState('');
  const [destLabel, setDestLabel] = useState('');
  const [hour, setHour] = useState(() => new Date().getHours());
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [routesData, setRoutesData] = useState(null);
  const [selectedRoute, setSelectedRoute] = useState('safest');

  // Geocoding search state
  const [geoQuery, setGeoQuery] = useState('');
  const [geoResults, setGeoResults] = useState([]);
  const [geoLoading, setGeoLoading] = useState(false);

  // Emergency Contacts state
  const [contacts, setContacts] = useState([]);
  const [newContact, setNewContact] = useState({ name: '', phone: '', relationship_label: '' });
  const [otpInputs, setOtpInputs] = useState({});

  // Safe Journey Setup & Live Monitoring state
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [gpsStatus, setGpsStatus] = useState({
    loading: false,
    lat: null,
    lon: null,
    accuracy_m: null,
    error: '',
    isManual: false,
  });
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [notifyOnArrival, setNotifyOnArrival] = useState(false);

  const [activeJourney, setActiveJourney] = useState(null);
  const [liveTelemetry, setLiveTelemetry] = useState({
    distanceToRouteM: null,
    distanceToDestM: null,
    isAccurate: true,
    intervalSeconds: 5,
    highAccuracy: true,
    isOffline: !navigator.onLine,
  });

  // Safety Check & Modals
  const [deviationTimeoutAt, setDeviationTimeoutAt] = useState(null);
  const [countdownSeconds, setCountdownSeconds] = useState(null);
  const [showArrivalModal, setShowArrivalModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(searchParams.get('report') === '1');
  const [reportCategory, setReportCategory] = useState('Eve Teasing / Verbal Harassment');
  const [reportLocation, setReportLocation] = useState('23.5350, 87.2950');
  const [reportDesc, setReportDesc] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const [layerVisibility, setLayerVisibility] = useState({
    h3: true,
    pois: true,
    hotspots: true,
  });

  const isNight = hour >= 20 || hour < 5;

  // Initialize Leaflet map
  useEffect(() => {
    if (mapRef.current || !mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, { zoomControl: false }).setView(DURGAPUR_CENTER, 13);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);

    layersRef.current.h3 = L.layerGroup().addTo(map);
    layersRef.current.pois = L.layerGroup().addTo(map);
    layersRef.current.hotspots = L.layerGroup().addTo(map);
    layersRef.current.routes = L.layerGroup().addTo(map);

    map.on('click', (e) => {
      setReportLocation(`${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`);
    });

    mapRef.current = map;
    loadSafetyMap();
    loadPOIs();

    return () => {
      stopGpsWatch();
      closeSseStream();
      map.remove();
      mapRef.current = null;
      userMarkerRef.current = null;
      trailRef.current = null;
    };
  }, []);

  // Online / offline listeners
  useEffect(() => {
    const onOffline = () => setLiveTelemetry((t) => ({ ...t, isOffline: true }));
    const onOnline = () => setLiveTelemetry((t) => ({ ...t, isOffline: false }));
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Load user contacts and current active journey when authenticated
  useEffect(() => {
    if (!user || !getAuthToken()) return;
    loadContacts();
    restoreActiveJourney();
    if (pendingSetupRef.current) {
      pendingSetupRef.current = false;
      openJourneySetup();
    }
  }, [user]);

  // SSE is a fast path, not the source of truth (reconnects and multi-worker
  // deployments can miss in-memory events). Reconcile with persisted state.
  useEffect(() => {
    if (!activeJourney?.id) return;
    let disposed = false;
    const sync = async () => {
      try {
        const data = await apiFetch('/api/journeys/current');
        if (disposed) return;
        if (!data.active) {
          stopGpsWatch(); closeSseStream(); setActiveJourney(null); setDeviationTimeoutAt(null);
          return;
        }
        const latest = data.journey;
        if (latest.state === 'ESCALATING' && shownEscalationRef.current !== latest.id) {
          const escalation = await apiFetch(`/api/journeys/${latest.id}/escalation`);
          if (disposed) return;
          shownEscalationRef.current = latest.id;
          onTriggerSOS({coords: lastPositionRef.current, escalationResult: escalation});
        }
        setDeviationTimeoutAt(latest.safety_check_timeout_at);
        setCheckReason(latest.safety_check_reason);
        setActiveJourney((prev) => {
          if (latest.active_route?.version !== prev?.active_route?.version) drawPolyline(latest.active_route.coordinates, '#10b981');
          return latest;
        });
      } catch (err) { if (!disposed) setStatusMessage(err.message); }
    };
    const id = setInterval(sync, 10000);
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => { disposed = true; clearInterval(id); window.removeEventListener('beforeunload', warn); };
  }, [activeJourney?.id, onTriggerSOS]);

  // Visible countdown timer synced with backend safety_check_timeout_at
  useEffect(() => {
    if (!deviationTimeoutAt || activeJourney?.state !== 'DEVIATION_CHECK') {
      setCountdownSeconds(null);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((new Date(deviationTimeoutAt).getTime() - Date.now()) / 1000));
      setCountdownSeconds(remaining);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deviationTimeoutAt, activeJourney?.state]);

  async function loadSafetyMap() {
    try {
      const res = await fetch('/safety-map');
      if (!res.ok) return;
      const geojson = await res.json();
      layersRef.current.h3.clearLayers();
      L.geoJSON(geojson, {
        style: (feat) => {
          const risk = feat.properties.mean_risk || 0.4;
          let color = '#10b981';
          if (risk > 0.6) color = '#ef4444';
          else if (risk > 0.35) color = '#f59e0b';
          return { color, weight: 1.5, fillOpacity: 0.28 };
        },
        onEachFeature: (feat, layer) => {
          layer.bindPopup(
            `<div class="text-xs font-sans text-slate-900">
              <b>Area H3 Cell:</b> ${feat.properties.h3_cell}<br/>
              <b>Predicted Risk:</b> ${feat.properties.mean_risk}<br/>
              <b>Regional Baseline:</b> ${feat.properties.regional_prior_name || 'West Bengal'}
            </div>`
          );
        },
      }).addTo(layersRef.current.h3);
    } catch (err) {
      console.warn('H3 map load pending:', err);
    }
  }

  async function loadPOIs() {
    try {
      const res = await fetch('/pois');
      if (!res.ok) return;
      const pois = await res.json();
      layersRef.current.pois.clearLayers();
      pois.forEach((p) => {
        let label = 'S';
        let bg = '#2563eb';
        if (p.category === 'police' || p.category === 'help_police') {
          label = 'P';
          bg = '#1d4ed8';
        } else if (p.category === 'hospital' || p.category === 'help_medical') {
          label = 'H';
          bg = '#dc2626';
        } else if (p.category === 'transit') {
          label = 'T';
          bg = '#d97706';
        }

        const customIcon = L.divIcon({
          html: `<div class="custom-poi-marker" style="width:22px;height:22px;background:${bg};font-weight:700;">${label}</div>`,
          className: '',
          iconSize: [22, 22],
        });

        L.marker([p.lat, p.lon], { icon: customIcon })
          .bindPopup(
            `<div class="text-xs font-sans text-slate-900">
              <b>${p.name || p.category}</b><br/>
              Category: ${p.category}
            </div>`
          )
          .addTo(layersRef.current.pois);
      });
    } catch (err) {
      console.warn('POIs load pending:', err);
    }
  }

  async function loadContacts() {
    try {
      const list = await apiFetch('/api/contacts');
      setContacts(list || []);
    } catch (err) {
      if (err.status === 401) setUser(null);
    }
  }

  async function restoreActiveJourney() {
    try {
      const data = await apiFetch('/api/journeys/current');
      if (data?.active && data.journey) {
        const j = data.journey;
        setActiveJourney(j);
        setCheckReason(j.safety_check_reason);
        if (j.state === 'CREATED') setStatusMessage('A planned journey was restored. Resume it or cancel it before creating another.');
        if (j.active_route?.coordinates) {
          drawPolyline(j.active_route.coordinates, '#10b981');
        }
        apiFetch(`/api/journeys/${j.id}/locations?limit=500`).then((data) => {
          if (!mapRef.current || !data.locations.length) return;
          trailRef.current?.remove();
          trailRef.current = L.polyline(data.locations.map((loc) => [loc.latitude, loc.longitude]), {color: '#60a5fa', weight: 3, dashArray: '5 7'}).addTo(mapRef.current);
        }).catch(() => {});
        if (j.safety_check_timeout_at) {
          setDeviationTimeoutAt(j.safety_check_timeout_at);
        }
        if (['ACTIVE', 'DEVIATION_CHECK', 'CONNECTION_LOST', 'ESCALATING'].includes(j.state)) {
          startGpsWatch(j.id, true);
          openSseStream(j.id);
        }
      }
    } catch (err) {
      if (err.status === 401) setUser(null);
    }
  }

  function applyPreset(fromKey, toKey, label) {
    const p1 = PRESETS[fromKey];
    const p2 = PRESETS[toKey];
    const o = `${p1[0].toFixed(4)}, ${p1[1].toFixed(4)}`;
    const d = `${p2[0].toFixed(4)}, ${p2[1].toFixed(4)}`;
    setOrigin(o);
    setDest(d);
    if (label) setDestLabel(label);
    requestRouteComparison(o, d, hour);
  }

  async function searchDestination(e) {
    e.preventDefault();
    if (geoQuery.trim().length < 2) return;
    setGeoLoading(true);
    try {
      const data = await apiFetch(`/api/geocode?q=${encodeURIComponent(geoQuery.trim())}`);
      setGeoResults(data.results || []);
    } catch (err) {
      setStatusMessage(err.message);
    } finally {
      setGeoLoading(false);
    }
  }

  async function requestRouteComparison(oStr = origin, dStr = dest, hr = hour) {
    if (activeJourney) return;
    const orig = coordinates(oStr);
    const dst = coordinates(dStr);
    if (!orig || !dst) {
      setStatusMessage('Choose a destination and allow GPS access first (or enter valid lat, lon for a route preview).');
      return;
    }

    setLoadingRoutes(true);
    setRoutesData(null);
    setStatusMessage('');
    try {
      const res = await fetch('/safe-routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start_lat: orig[0],
          start_lon: orig[1],
          end_lat: dst[0],
          end_lon: dst[1],
          hour: hr,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setRoutesData(data);
        drawSelectedRoute(data, 'safest');
      } else {
        const error = await res.json();
        setRoutesData(null);
        setStatusMessage(error.detail || 'Could not compute a real road route.');
      }
    } catch (err) {
      setStatusMessage('Route calculation error: ' + err.message);
    } finally {
      setLoadingRoutes(false);
    }
  }

  function drawPolyline(coords, color) {
    if (!layersRef.current.routes || !mapRef.current || !coords?.length) return;
    layersRef.current.routes.clearLayers();
    const line = L.polyline(coords, { color, weight: 5, opacity: 0.9 }).addTo(
      layersRef.current.routes
    );
    mapRef.current.fitBounds(line.getBounds(), { padding: [60, 60] });
  }

  function drawSelectedRoute(data, type) {
    setSelectedRoute(type);
    const targetLabel = type === 'safest' ? 'lower_predicted_risk' : 'shortest';
    const route = data.routes.find((r) => r.label === targetLabel);
    if (!route) return;
    drawPolyline(route.coordinates, type === 'safest' ? '#10b981' : '#f59e0b');
  }

  function requestBrowserGps() {
    if (!navigator.geolocation) {
      setGpsStatus({
        loading: false,
        lat: null,
        lon: null,
        accuracy_m: null,
        error: 'Geolocation API is not supported in this browser.',
        isManual: false,
      });
      return;
    }

    setGpsStatus((prev) => ({ ...prev, loading: true, error: '' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const coordStr = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
        setOrigin(coordStr);
        lastPositionRef.current = { lat: latitude, lon: longitude, accuracy_m: accuracy };
        updateUserMarker(latitude, longitude);
        mapRef.current?.panTo([latitude, longitude]);
        setGpsStatus({
          loading: false,
          lat: latitude,
          lon: longitude,
          accuracy_m: Math.max(1, Math.round(accuracy)),
          error: '',
          isManual: false,
        });
        if (coordinates(dest)) requestRouteComparison(coordStr, dest, hour);
      },
      (err) => {
        const deniedMsg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Enable location permission in browser settings and retry. Manual coordinates cannot enable live monitoring.'
            : `Unable to read GPS location (${err.message}).`;
        setGpsStatus({
          loading: false,
          lat: null,
          lon: null,
          accuracy_m: null,
          error: deniedMsg,
          isManual: false,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  function openJourneySetup() {
    if (!user || !getAuthToken()) {
      pendingSetupRef.current = true;
      setShowAuthModal(true);
      return;
    }
    setConsentConfirmed(false);
    setShowSetupModal(true);
    requestBrowserGps();
    loadContacts();
    apiFetch('/api/journey-readiness').then(setReadiness).catch((err) => setStatusMessage(err.message));
  }

  async function confirmAndStartJourney(e) {
    e.preventDefault();
    if (startingJourney || !consentConfirmed) return;
    const destParts = coordinates(dest);
    if (!destParts || !navigator.geolocation) {
      setStatusMessage('Select your destination and grant GPS access.');
      return;
    }
    setStartingJourney(true);
    try {
      const fix = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
        resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      ));
      const origParts = [fix.coords.latitude, fix.coords.longitude];
      lastPositionRef.current = {lat: origParts[0], lon: origParts[1], accuracy_m: fix.coords.accuracy};
      const created = await apiFetch('/api/journeys', {
        method: 'POST',
        body: JSON.stringify({
          start_lat: origParts[0],
          start_lon: origParts[1],
          start_accuracy_m: Math.max(1, fix.coords.accuracy),
          start_is_manual: false,
          dest_lat: destParts[0],
          dest_lon: destParts[1],
          dest_label: destLabel,
          route_label: selectedRoute === 'safest' ? 'lower_predicted_risk' : 'shortest',
          travel_hour: hour,
          consent_confirmed: consentConfirmed,
          notify_contacts_on_arrival: notifyOnArrival,
        }),
      });

      // Preserve a CREATED session if starting fails; it can be resumed or cancelled.
      setActiveJourney(created);
      const started = await apiFetch(`/api/journeys/${created.id}/start`, { method: 'POST' });
      setActiveJourney(started);
      setShowSetupModal(false);
      if (started.active_route?.coordinates) {
        drawPolyline(started.active_route.coordinates, '#10b981');
      }
      startGpsWatch(started.id, true);
      openSseStream(started.id);
      setStatusMessage('Safe Journey monitoring started using device GPS.');
    } catch (err) {
      setStatusMessage(err.message);
    } finally {
      setStartingJourney(false);
    }
  }

  function updateUserMarker(lat, lon) {
    if (!mapRef.current) return;
    if (!userMarkerRef.current) {
      const icon = L.divIcon({
        html: `<div class="custom-poi-marker" style="width:24px;height:24px;background:#2563eb;font-weight:700;">U</div>`,
        className: '',
        iconSize: [24, 24],
      });
      userMarkerRef.current = L.marker([lat, lon], { icon }).addTo(mapRef.current);
    } else {
      userMarkerRef.current.setLatLng([lat, lon]);
    }
    if (!mapRef.current.getBounds().pad(-0.2).contains([lat, lon])) {
      mapRef.current.panTo([lat, lon]);
    }
  }

  function startGpsWatch(journeyId, highAccuracy = true) {
    stopGpsWatch();
    if (!navigator.geolocation) return;

    lastSentTimeRef.current = 0;
    const onPosition = async (pos) => {
        const now = Date.now();
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        lastPositionRef.current = { lat: latitude, lon: longitude, accuracy_m: accuracy };
        updateUserMarker(latitude, longitude);
        if (sendingRef.current || now - lastSentTimeRef.current < adaptiveIntervalMsRef.current) return;
        sendingRef.current = true;
        lastSentTimeRef.current = now;
        try {
          const res = await apiFetch(`/api/journeys/${journeyId}/locations`, {
            method: 'POST',
            body: JSON.stringify({
              latitude,
              longitude,
              accuracy_m: Math.max(1, accuracy || 20),
              recorded_at: new Date(pos.timestamp || now).toISOString(),
              speed_mps: speed !== null && speed >= 0 ? speed : null,
              heading_deg: heading !== null && heading >= 0 && heading <= 360 ? heading : null,
            }),
          });

          adaptiveIntervalMsRef.current = (res.recommended_interval_seconds || 5) * 1000;
          setLiveTelemetry((prev) => ({
            ...prev,
            distanceToRouteM: res.distance_to_route_m,
            distanceToDestM: res.distance_to_destination_m,
            isAccurate: res.is_accurate,
            intervalSeconds: res.recommended_interval_seconds,
            highAccuracy: res.high_accuracy_recommended,
          }));

          setActiveJourney((prev) => (prev ? { ...prev, state: res.state } : prev));
          if (res.safety_check_timeout_at) {
            setDeviationTimeoutAt(res.safety_check_timeout_at);
          }
          setCheckReason(res.safety_check_reason);
          if (!trailRef.current && mapRef.current) trailRef.current = L.polyline([], {color: '#60a5fa', weight: 3, dashArray: '5 7'}).addTo(mapRef.current);
          trailRef.current?.addLatLng([latitude, longitude]);
          if (res.arrival_detected) {
            setShowArrivalModal(true);
          }
        } catch (err) {
          if (err.status !== 409) setStatusMessage(err.message);
          lastSentTimeRef.current = 0;
        } finally {
          sendingRef.current = false;
        }
    };
    const onError = (err) => setStatusMessage(`GPS interrupted: ${err.message}. Contacts can only see the last known location.`);
    const options = { enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: 15000 };
    watchIdRef.current = navigator.geolocation.watchPosition(onPosition, onError, options);
    // Some devices emit watch events only when moving. Request fresh stationary
    // fixes too; never relabel a cached location with a new timestamp.
    gpsPollRef.current = setInterval(() => navigator.geolocation.getCurrentPosition(onPosition, onError, options), 5000);
  }

  function stopGpsWatch() {
    clearInterval(gpsPollRef.current);
    gpsPollRef.current = null;
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }

  function openSseStream(journeyId) {
    closeSseStream();
    const token = getAuthToken();
    if (!token) return;

    const es = new EventSource(`/api/journeys/${journeyId}/events?token=${encodeURIComponent(token)}`);
    es.addEventListener('location_update', (ev) => {
      const payload = JSON.parse(ev.data);
      setActiveJourney((prev) => (prev ? { ...prev, state: payload.state } : prev));
      if (payload.safety_check_timeout_at) {
        setDeviationTimeoutAt(payload.safety_check_timeout_at);
      }
    });
    es.addEventListener('escalation', (ev) => {
      const payload = JSON.parse(ev.data);
      setActiveJourney((prev) => (prev ? { ...prev, state: payload.state } : prev));
      shownEscalationRef.current = journeyId;
      onTriggerSOS({
        coords: lastPositionRef.current,
        escalationResult: payload,
      });
    });
    es.addEventListener('connection_lost', (ev) => {
      const payload = JSON.parse(ev.data);
      setActiveJourney((prev) => (prev ? { ...prev, state: payload.state } : prev));
      setStatusMessage('Connection lost: monitoring paused until device reconnects.');
    });
    es.addEventListener('state_change', (ev) => {
      const payload = JSON.parse(ev.data);
      setActiveJourney((prev) => (prev ? { ...prev, state: payload.state } : prev));
    });
    sseRef.current = es;
  }

  function closeSseStream() {
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
  }

  async function handleConfirmSafe() {
    if (!activeJourney) return;
    const applyConfirm = async (lat, lon, accuracy) => {
      const res = await apiFetch(`/api/journeys/${activeJourney.id}/confirm-safe`, {
        method: 'POST',
        body: JSON.stringify({
          current_lat: lat,
          current_lon: lon,
          accuracy_m: accuracy || 20,
        }),
      });
      setDeviationTimeoutAt(null);
      setActiveJourney(res.journey);
      if (res.recalculated_route?.coordinates) {
        drawPolyline(res.recalculated_route.coordinates, '#10b981');
      }
      setStatusMessage(res.reroute_error ? `Safety confirmed, but rerouting failed: ${res.reroute_error}` : 'Safety confirmed. Route recalculated from current GPS.');
    };

    // Acknowledge the check-in immediately from the most recent watch fix;
    // waiting for another GPS acquisition could let a nearly-expired deadline fire.
    const latest = lastPositionRef.current;
    if (latest) {
      await applyConfirm(latest.lat, latest.lon, latest.accuracy_m).catch((err) => setStatusMessage(err.message));
      return;
    }
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          applyConfirm(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy).catch((e) =>
            setStatusMessage(e.message)
          ),
        () => {
          const fallback = lastPositionRef.current;
          if (!fallback) { setStatusMessage('Current GPS is unavailable. Retry GPS to confirm and reroute.'); return; }
          applyConfirm(fallback.lat, fallback.lon, fallback.accuracy_m).catch((e) =>
            setStatusMessage(e.message)
          );
        },
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }
  }

  async function handleReportDanger() {
    if (!activeJourney) return;
    // Send the alert before handing focus to the native dialer.
    const alertPromise = sendDangerAlert();
    window.location.assign('tel:112');
    await alertPromise;
  }

  async function sendDangerAlert() {
    if (!activeJourney) return;
    try {
      const pos = lastPositionRef.current;
      const res = await apiFetch(`/api/journeys/${activeJourney.id}/report-danger`, {
        method: 'POST',
        body: JSON.stringify(pos ? { latitude: pos.lat, longitude: pos.lon } : {}),
        keepalive: true,
      });
      setActiveJourney(res.journey);
      setDeviationTimeoutAt(null);
      shownEscalationRef.current = activeJourney.id;
      onTriggerSOS({ coords: pos, escalationResult: res });
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  async function handleCompleteJourney() {
    if (!activeJourney) return;
    try {
      const res = await apiFetch(`/api/journeys/${activeJourney.id}/complete`, { method: 'POST' });
      stopGpsWatch();
      closeSseStream();
      setActiveJourney(null);
      trailRef.current?.remove(); trailRef.current = null;
      setShowArrivalModal(false);
      setDeviationTimeoutAt(null);
      setStatusMessage('Safe Journey completed.');
      if (res.arrival_notifications?.length) {
        const failed = res.arrival_notifications.filter((n) => n.status !== 'ACCEPTED' && n.status !== 'DELIVERED');
        if (failed.length) {
          setStatusMessage(`Journey completed. Arrival SMS status: ${failed[0].status}`);
        }
      }
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  async function handleCancelJourney() {
    if (!activeJourney) return;
    try {
      await apiFetch(`/api/journeys/${activeJourney.id}/cancel`, { method: 'POST' });
      stopGpsWatch();
      closeSseStream();
      setActiveJourney(null);
      trailRef.current?.remove(); trailRef.current = null;
      setDeviationTimeoutAt(null);
      setStatusMessage('Journey monitoring cancelled.');
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        authMode === 'login'
          ? { email: authForm.email, password: authForm.password }
          : authForm;
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      saveAuthSession(data.access_token, data.user);
      setUser(data.user);
      setShowAuthModal(false);
      setAuthForm({ name: '', email: '', phone: '', password: '' });
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleAddContact(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/contacts', {
        method: 'POST',
        body: JSON.stringify(newContact),
      });
      setNewContact({ name: '', phone: '', relationship_label: '' });
      await loadContacts();
      const disp = res.verification_dispatch;
      setStatusMessage(
        disp.status === 'ACCEPTED' || disp.status === 'DELIVERED'
          ? 'Verification code sent via SMS.'
          : `Contact saved as unverified (${disp.status}: ${disp.error_detail || 'SMS provider not configured'}).`
      );
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  async function handleVerifyContact(contactId) {
    const code = otpInputs[contactId];
    if (!code) return;
    try {
      await apiFetch(`/api/contacts/${contactId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      await loadContacts();
      setStatusMessage('Emergency contact verified.');
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  async function handleDeleteContact(contactId) {
    try {
      await apiFetch(`/api/contacts/${contactId}`, { method: 'DELETE' });
      await loadContacts();
    } catch (err) {
      setStatusMessage(err.message);
    }
  }

  function toggleLayer(key) {
    const next = !layerVisibility[key];
    setLayerVisibility((prev) => ({ ...prev, [key]: next }));
    const group = layersRef.current[key];
    if (!mapRef.current || !group) return;
    if (next) mapRef.current.addLayer(group);
    else mapRef.current.removeLayer(group);
  }

  async function handleSubmitReport(e) {
    e.preventDefault();
    const coords = reportLocation.split(',').map((s) => parseFloat(s.trim()));
    if (coords.some(Number.isNaN)) return;

    try {
      const res = await apiFetch('/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: reportCategory,
          lat: coords[0],
          lon: coords[1],
          description: reportDesc,
        }),
      });
      if (res.id) {
        setShowReportModal(false);
        setReportDesc('');
        setStatusMessage('Incident report submitted to the administrative review queue.');
      }
    } catch (err) {
      setStatusMessage('Failed to submit report: ' + err.message);
    }
  }

  const shortest = routesData?.routes.find((r) => r.label === 'shortest');
  const safest = routesData?.routes.find((r) => r.label === 'lower_predicted_risk');
  const verifiedContacts = contacts.filter((c) => c.verified && c.notification_enabled !== false);

  return (
    <div className="relative flex-1 bg-slate-950 text-slate-100 overflow-hidden" style={{ height: 'calc(100vh - 60px)' }}>
      {/* Floating Control Panel */}
      <aside className="absolute top-4 left-4 z-20 w-96 max-w-[calc(100vw-2rem)] max-h-[calc(100%-2rem)] overflow-y-auto bg-slate-900/95 backdrop-blur-sm rounded-lg border border-slate-700 shadow-2xl p-4 space-y-4">
        {/* Account Bar */}
        <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-800">
          {user ? (
            <>
              <span className="text-slate-300 truncate">
                Signed in: <b className="text-white">{user.name}</b>
              </span>
              <button
                onClick={() => {
                  if (activeJourney) {
                    setStatusMessage('Complete or cancel your journey before signing out.');
                    return;
                  }
                  stopGpsWatch();
                  closeSseStream();
                  clearAuthSession();
                  setUser(null);
                  setContacts([]);
                }}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-400">Sign in to enable live Safe Journey</span>
              <button
                onClick={() => setShowAuthModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1E4B8F] hover:bg-blue-700 text-white font-medium cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            </>
          )}
        </div>

        {/* Tabs */}
        <div className="flex rounded-md bg-slate-950 p-1 border border-slate-800 text-xs font-medium">
          <button
            onClick={() => setActiveTab('journey')}
            className={`flex-1 py-1.5 rounded transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'journey' ? 'bg-[#1E4B8F] text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            <span>Safe Routing</span>
          </button>
          <button
            onClick={() => setActiveTab('safety')}
            className={`flex-1 py-1.5 rounded transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'safety' ? 'bg-[#1E4B8F] text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Layers</span>
          </button>
          <button
            onClick={() => setActiveTab('contacts')}
            className={`flex-1 py-1.5 rounded transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'contacts' ? 'bg-[#1E4B8F] text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Contacts</span>
          </button>
        </div>

        {liveTelemetry.isOffline && (
          <div className="p-2.5 rounded bg-amber-950/60 border border-amber-500/50 text-[11px] text-amber-200 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Device is offline. GPS updates will resume when connectivity returns.</span>
          </div>
        )}

        {statusMessage && (
          <div className="p-2.5 rounded bg-blue-950/60 border border-blue-500/40 text-[11px] text-blue-200 flex items-center justify-between">
            <span>{statusMessage}</span>
            <button onClick={() => setStatusMessage('')} className="text-blue-300 hover:text-white ml-2 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: SAFE ROUTING & LIVE JOURNEY */}
        {activeTab === 'journey' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-semibold text-white uppercase tracking-wider">
                  Safe Journey &amp; Routing
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Search destinations or select Durgapur hubs.
                </p>
              </div>
              <button
                onClick={() => setShowReportModal(true)}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Report</span>
              </button>
            </div>

            {/* Destination Geocoding Search */}
            <form onSubmit={searchDestination} className="flex gap-1.5">
              <input
                type="text"
                value={geoQuery}
                onChange={(e) => setGeoQuery(e.target.value)}
                placeholder="Search destination (e.g. City Centre Durgapur)..."
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={geoLoading}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white cursor-pointer"
              >
                {geoLoading ? '...' : 'Find'}
              </button>
            </form>

            {geoResults.length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded border border-slate-700 bg-slate-950 divide-y divide-slate-800 text-[11px]">
                {geoResults.map((g, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const d = `${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}`;
                      setDest(d);
                      setDestLabel(g.display_name.split(',')[0]);
                      setGeoResults([]);
                      requestRouteComparison(origin, d, hour);
                    }}
                    className="w-full text-left px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 cursor-pointer"
                  >
                    {g.display_name}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="text-[11px] font-medium text-slate-400 block mb-1.5">
                Quick Durgapur Hubs:
              </label>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {[
                  ['city_centre', 'nit', 'City Centre to NIT'],
                  ['station', 'city_centre', 'Station to City Centre'],
                  ['benachity', 'bidhannagar', 'Benachity to Bidhannagar'],
                  ['muchipara', 'station', 'Muchipara to Station'],
                ].map(([from, to, label]) => (
                  <button
                    key={label}
                    onClick={() => applyPreset(from, to, label)}
                    className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-left truncate flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Navigation className="w-3 h-3 text-blue-400 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-slate-400 font-medium">Origin (Lat, Lon):</label>
                <div className="flex gap-1.5 mt-1">
                  <input
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-blue-500 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={requestBrowserGps}
                    title="Use current device GPS"
                    className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-blue-300 cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="text-slate-400 font-medium">Destination (Lat, Lon):</label>
                <input
                  type="text"
                  value={dest}
                  onChange={(e) => setDest(e.target.value)}
                  className="w-full mt-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-blue-500 font-mono text-xs"
                />
              </div>
              <div>
                <div className="flex justify-between items-center text-slate-400 font-medium">
                  <span>Time of Travel:</span>
                  <span className={isNight ? 'text-amber-400 font-semibold' : 'text-blue-400 font-semibold'}>
                    {String(hour).padStart(2, '0')}:00 {isNight ? '(Night Mode)' : '(Day Mode)'}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="23"
                  value={hour}
                  onChange={(e) => setHour(parseInt(e.target.value, 10))}
                  className="w-full accent-blue-500 mt-1 cursor-pointer"
                />
              </div>
            </div>

            <button
              onClick={() => requestRouteComparison()}
              disabled={loadingRoutes}
              className="w-full py-2 rounded bg-[#1E4B8F] hover:bg-blue-700 disabled:opacity-60 font-semibold text-xs text-white shadow transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{loadingRoutes ? 'Evaluating Segments...' : 'Evaluate Route Safety'}</span>
            </button>

            {routesData && !activeJourney && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <p className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                  Select Preferred Path:
                </p>

                {shortest && (
                  <div
                    onClick={() => drawSelectedRoute(routesData, 'shortest')}
                    className={`cursor-pointer p-3 rounded border transition space-y-1 ${
                      selectedRoute === 'shortest'
                        ? 'bg-amber-950/40 border-amber-500'
                        : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-400" /> Shortest Distance Route
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {Math.round((shortest.estimated_duration_s || 0) / 60)} min
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>Distance: {(shortest.total_distance_m / 1000).toFixed(2)} km</span>
                      <span>Risk Index: {(shortest.mean_predicted_risk * 100).toFixed(0)}/100</span>
                    </div>
                  </div>
                )}

                {safest && (
                  <div
                    onClick={() => drawSelectedRoute(routesData, 'safest')}
                    className={`cursor-pointer p-3 rounded border transition space-y-1 ${
                      selectedRoute === 'safest'
                        ? 'bg-emerald-950/40 border-emerald-500'
                        : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Lower Predicted Risk Route
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        {Math.round((safest.estimated_duration_s || 0) / 60)} min
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>Distance: {(safest.total_distance_m / 1000).toFixed(2)} km</span>
                      <span>Risk Index: {(safest.mean_predicted_risk * 100).toFixed(0)}/100</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!activeJourney ? (
              <button
                onClick={openJourneySetup}
                className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs tracking-wider text-white shadow transition cursor-pointer"
              >
                START SAFE JOURNEY
              </button>
            ) : (
              <div className="p-3 rounded bg-slate-950 border border-blue-500/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-blue-300 flex items-center gap-2">
                    <span className="w-2 h-2 rounded bg-emerald-400 inline-block" />
                    State: {activeJourney.state}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    Interval: {liveTelemetry.intervalSeconds}s
                  </span>
                </div>

                {activeJourney.state === 'CREATED' && <button className="w-full py-2 bg-emerald-700 rounded" onClick={async () => {
                  try {
                    if (!navigator.geolocation) throw new Error('GPS is required for live monitoring.');
                    await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {enableHighAccuracy: true, maximumAge: 0, timeout: 15000}));
                    const started = await apiFetch(`/api/journeys/${activeJourney.id}/start`, {method: 'POST'});
                    setActiveJourney(started); setShowSetupModal(false);
                    startGpsWatch(started.id); openSseStream(started.id);
                  } catch (err) { setStatusMessage(err.message); }
                }}>Resume planned journey</button>}
                <p className="text-[11px] text-amber-300">Keep this page open. Blue dashes show your actual GPS trail; green shows the planned route. Background tracking is not guaranteed.</p>
                <div className="text-[11px] text-slate-300 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Distance to Route:</span>
                    <span className="font-medium text-white">
                      {liveTelemetry.distanceToRouteM !== null
                        ? `${liveTelemetry.distanceToRouteM} m`
                        : 'Waiting for GPS...'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">To Destination:</span>
                    <span className="font-medium text-white">
                      {liveTelemetry.distanceToDestM !== null
                        ? `${(liveTelemetry.distanceToDestM / 1000).toFixed(2)} km`
                        : '--'}
                    </span>
                  </div>
                </div>

                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Keep this browser tab open in the foreground for continuous device GPS updates.
                </p>

                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <button
                    onClick={handleReportDanger}
                    className="px-2 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold transition cursor-pointer"
                  >
                    I Need Help
                  </button>
                  <button
                    onClick={handleCompleteJourney}
                    className="px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Flag className="w-3 h-3" /> Finish
                  </button>
                  <button
                    onClick={handleCancelJourney}
                    className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-medium transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LAYERS */}
        {activeTab === 'safety' && (
          <div className="space-y-3 text-xs">
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider">
                Geospatial Layers
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Toggle map data layers computed from OpenStreetMap and verified reports.
              </p>
            </div>
            <div className="space-y-2">
              {[
                ['h3', 'H3 Spatial Risk Hexagons'],
                ['pois', 'Safety POIs (Police, Hospitals, Transit)'],
                ['hotspots', 'Validated Incident Hotspots'],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-2.5 rounded bg-slate-950 border border-slate-800 cursor-pointer"
                >
                  <span className="text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={layerVisibility[key]}
                    onChange={() => toggleLayer(key)}
                    className="accent-blue-500 w-4 h-4 cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: REAL EMERGENCY CONTACTS MANAGEMENT */}
        {activeTab === 'contacts' && (
          <div className="space-y-3 text-xs">
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider">
                Trusted Emergency Contacts
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Only verified contacts receive automated SMS alerts during an escalation.
              </p>
            </div>

            {!user ? (
              <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
                <p className="text-slate-300">Sign in to manage and verify your emergency contacts.</p>
                <button
                  onClick={() => setShowAuthModal(true)}
                  className="w-full py-2 rounded bg-[#1E4B8F] hover:bg-blue-700 text-white font-semibold cursor-pointer"
                >
                  Sign In / Register
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={handleAddContact} className="space-y-2 p-3 rounded bg-slate-950 border border-slate-800">
                  <input
                    type="text"
                    required
                    placeholder="Contact name"
                    value={newContact.name}
                    onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Phone (+919876543210)"
                    value={newContact.phone}
                    onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Relationship (e.g. Mother, Sister)"
                    value={newContact.relationship_label}
                    onChange={(e) => setNewContact({ ...newContact, relationship_label: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  />
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded bg-[#1E4B8F] hover:bg-blue-700 text-white font-semibold cursor-pointer"
                  >
                    Add Trusted Contact
                  </button>
                </form>

                <div className="space-y-2">
                  {contacts.length === 0 ? (
                    <p className="text-slate-400 text-[11px]">No emergency contacts added yet.</p>
                  ) : (
                    contacts.map((c) => (
                      <div key={c.id} className="p-2.5 rounded bg-slate-950 border border-slate-800 space-y-2">
                        <div className="flex justify-between items-start">
                          <div>
                            <div className="font-semibold text-white">
                              {c.name} {c.relationship_label ? `(${c.relationship_label})` : ''}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">{c.phone}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded border ${
                                c.verified
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {c.verified ? 'Verified' : 'Unverified'}
                            </span>
                            <button
                              onClick={() => handleDeleteContact(c.id)}
                              className="text-slate-400 hover:text-red-400 cursor-pointer"
                              title="Remove contact"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {!c.verified && (
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              placeholder="Enter 6-digit OTP"
                              value={otpInputs[c.id] || ''}
                              onChange={(e) => setOtpInputs({ ...otpInputs, [c.id]: e.target.value })}
                              className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifyContact(c.id)}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                            >
                              Verify
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </aside>

      {/* Map Canvas */}
      <div ref={mapContainerRef} className="w-full h-full z-10" />

      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-700 rounded-lg p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white">
                {authMode === 'login' ? 'Sign In to OMEN SECURE' : 'Create Safety Account'}
              </h3>
              <button onClick={() => setShowAuthModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {authError && (
              <div className="p-2.5 rounded bg-red-950/60 border border-red-500/40 text-xs text-red-200">
                {authError}
              </div>
            )}
            <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
              {authMode === 'register' && (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Mobile Number (+91...)"
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-slate-100"
                  />
                </>
              )}
              <input
                type="email"
                required
                placeholder="Email Address"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-slate-100"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (min 8 chars)"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-slate-100"
              />
              <button
                type="submit"
                className="w-full py-2 rounded bg-[#1E4B8F] hover:bg-blue-700 font-semibold text-white cursor-pointer"
              >
                {authMode === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            </form>
            <button
              type="button"
              onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
              className="w-full text-center text-xs text-blue-300 hover:underline cursor-pointer"
            >
              {authMode === 'login' ? 'Need an account? Register' : 'Already have an account? Sign In'}
            </button>
          </div>
        </div>
      )}

      {/* Safe Journey Setup & Explicit Consent Modal */}
      {showSetupModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={confirmAndStartJourney}
            className="max-w-md w-full max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-lg p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white">Confirm Safe Journey Setup</h3>
              <button type="button" onClick={() => setShowSetupModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {statusMessage && <p role="status" className="text-amber-300">{statusMessage}</p>}
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
              <div className="font-semibold">1. Where are you going?</div>
              <div className="flex gap-2">
                <input aria-label="Search journey destination" value={geoQuery} onChange={(e) => setGeoQuery(e.target.value)} placeholder="Search a place or address" className="min-w-0 flex-1 bg-slate-800 rounded p-2" />
                <button type="button" disabled={geoLoading} onClick={searchDestination} className="p-2 bg-blue-800 rounded">{geoLoading ? 'Searching…' : 'Find'}</button>
              </div>
              <div className="max-h-28 overflow-y-auto">
                {geoResults.map((g, i) => <button key={i} type="button" className="block w-full text-left p-2 hover:bg-slate-800" onClick={() => {
                  const value = `${g.lat}, ${g.lon}`;
                  setDest(value); setDestLabel(g.display_name); setGeoResults([]);
                  if (coordinates(origin)) requestRouteComparison(origin, value, hour);
                }}>{g.display_name}</button>)}
              </div>
              <label className="block text-slate-400">Destination coordinates (or select a search result)
                <input required aria-label="Journey destination coordinates" value={dest} onChange={(e) => {setDest(e.target.value); setDestLabel(''); setRoutesData(null);}} placeholder="Latitude, longitude" className="w-full bg-slate-800 rounded p-2 mt-1" />
              </label>
              <p>{destLabel}</p>
            </div>
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex justify-between font-semibold"><span>2. Allow GPS &amp; choose a route</span><button type="button" onClick={requestBrowserGps} className="text-blue-300">{gpsStatus.loading ? 'Locating…' : 'Use my location'}</button></div>
              {gpsStatus.error && <p className="text-amber-300">{gpsStatus.error}</p>}
              {gpsStatus.lat !== null && <p className="text-emerald-300">Current GPS: {gpsStatus.lat.toFixed(5)}, {gpsStatus.lon.toFixed(5)} (±{gpsStatus.accuracy_m}m)</p>}
              <button type="button" disabled={loadingRoutes || !coordinates(dest) || gpsStatus.lat === null} onClick={() => requestRouteComparison()} className="w-full p-2 rounded bg-blue-800 disabled:opacity-50">{loadingRoutes ? 'Finding road routes…' : 'Compare road routes'}</button>
              {routesData?.routes.map((r) => <label key={r.label} className="block cursor-pointer p-2 rounded border border-slate-700">
                <input type="radio" name="journeyRoute" checked={selectedRoute === (r.label === 'shortest' ? 'shortest' : 'safest')} onChange={() => drawSelectedRoute(routesData, r.label === 'shortest' ? 'shortest' : 'safest')} />{' '}
                {r.label === 'shortest' ? 'Shortest' : 'Lower predicted risk'} · {(r.total_distance_m / 1000).toFixed(2)} km · {Math.ceil(r.estimated_duration_s / 60)} min
              </label>)}
              <p className="text-slate-400">Road-based environmental risk estimates are not a guarantee of safety.</p>
            </div>
            {readiness && <div className="text-amber-300 space-y-1">
              {!readiness.routing_ready && <p>Routing unavailable: the server needs a scored OSM road graph.</p>}
              {!readiness.sms_ready && <p>SMS is not configured. Contacts will NOT receive automatic alerts.</p>}
              {!readiness.live_sharing_ready && <p>Live sharing needs a public server URL. Only static location pins can be sent.</p>}
              <p>{readiness.warning}</p>
            </div>}
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1">
              <div className="font-semibold text-white">
                3. Verified Emergency Contacts ({verifiedContacts.length})
              </div>
              {verifiedContacts.length === 0 ? (
                <p className="text-amber-300">
                  No verified contacts configured. Add &amp; verify a contact in the Contacts tab to receive SMS alerts.
                </p>
              ) : (
                <p className="text-slate-300">
                  {verifiedContacts.map((c) => `${c.name} (${c.phone})`).join(', ')}
                </p>
              )}
            </div>

            <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnArrival}
                onChange={(e) => setNotifyOnArrival(e.target.checked)}
                className="mt-0.5 accent-blue-500"
              />
              <span>Notify my verified emergency contacts when I complete this journey.</span>
            </label>

            <label className="flex items-start gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-0.5 accent-blue-500"
              />
              <span>
                I understand and authorize live journey monitoring and automatic location sharing with verified contacts if I do not respond to a route-deviation or unusual-stop check-in. If I report danger, open my device SOS dialer. Service configuration above determines whether alerts can be dispatched.
              </span>
            </label>

            <button
              type="submit"
              disabled={startingJourney || !consentConfirmed || gpsStatus.lat === null || !coordinates(dest) || !routesData || loadingRoutes}
              className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-semibold text-white cursor-pointer"
            >
              {startingJourney ? 'Starting…' : 'Confirm & Start Monitoring'}
            </button>
          </form>
        </div>
      )}

      {/* Deviation Safety Check Modal (Triggered by Confirmed Backend Deviation) */}
      {activeJourney?.state === 'DEVIATION_CHECK' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-amber-500 rounded-lg p-6 shadow-2xl space-y-4">
            <div className="w-10 h-10 rounded bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-base font-bold text-white">Safety Check</h3>
              <p className="text-xs text-slate-200">
                {checkReason === 'UNUSUAL_STOP' ? 'You appear to have stopped for an unusually long time.' : 'Your location appears to be away from your planned route.'} Are you safe?
              </p>
              <p className="text-[11px] text-amber-300">
                Emergency escalation will start automatically if you do not respond
                {countdownSeconds !== null ? ` within ${countdownSeconds}s` : ' before timeout'}.
              </p>
            </div>
            <div className="space-y-2 pt-2">
              <button
                onClick={handleConfirmSafe}
                className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs text-white transition cursor-pointer"
              >
                I&apos;m Safe
              </button>
              <button
                onClick={handleReportDanger}
                className="w-full py-2.5 rounded bg-red-600 hover:bg-red-500 font-bold text-xs text-white transition cursor-pointer"
              >
                I Need Help
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Arrival Modal */}
      {showArrivalModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-emerald-500 rounded-lg p-6 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Destination Reached</h3>
              <p className="text-xs text-slate-300 mt-1">
                GPS indicates you have arrived at {destLabel}. Confirm to complete journey monitoring.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleCompleteJourney}
                className="flex-1 py-2 rounded bg-emerald-600 hover:bg-emerald-500 font-medium text-xs text-white transition cursor-pointer"
              >
                Confirm Safe Arrival
              </button>
              <button
                onClick={() => setShowArrivalModal(false)}
                className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 font-medium text-xs text-slate-300 transition cursor-pointer"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Hazard Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-lg p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" /> Report Urban Safety Hazard
              </h3>
              <button
                onClick={() => setShowReportModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Submitted reports are placed in the Municipal Admin Review Queue for verification before updating safety weights.
            </p>
            <form onSubmit={handleSubmitReport} className="space-y-3 text-xs">
              <div>
                <label className="text-slate-300 block mb-1">Incident Category</label>
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                >
                  <option>Eve Teasing / Verbal Harassment</option>
                  <option>Stalking / Following</option>
                  <option>Poor / Broken Street Lighting</option>
                  <option>Unsafe Crowd / Drinking in Public</option>
                  <option>Deserted / Isolated Stretch</option>
                  <option>Physical Assault / Attempt</option>
                  <option>Other Suspicious Activity</option>
                </select>
              </div>
              <div>
                <label className="text-slate-300 block mb-1">Coordinates (Click map to position)</label>
                <input
                  type="text"
                  value={reportLocation}
                  onChange={(e) => setReportLocation(e.target.value)}
                  required
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-300 block mb-1">Details and Observations</label>
                <textarea
                  rows={3}
                  value={reportDesc}
                  onChange={(e) => setReportDesc(e.target.value)}
                  required
                  placeholder="Describe conditions observed, lighting state, or suspicious circumstances..."
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 placeholder-slate-500"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded bg-amber-600 hover:bg-amber-500 font-semibold text-white text-xs tracking-wider transition cursor-pointer"
              >
                Submit Report for Admin Verification
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
