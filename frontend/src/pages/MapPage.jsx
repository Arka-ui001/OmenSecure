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

  // Auth state
  const [user, setUser] = useState(() => getStoredUser());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [authError, setAuthError] = useState('');

  // Tabs & Route Planning state
  const [activeTab, setActiveTab] = useState('journey');
  const [origin, setOrigin] = useState('23.5350, 87.2950');
  const [dest, setDest] = useState('23.5480, 87.2930');
  const [destLabel, setDestLabel] = useState('NIT Durgapur');
  const [hour, setHour] = useState(21);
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
  }, [user]);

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
        if (j.active_route?.coordinates) {
          drawPolyline(j.active_route.coordinates, '#10b981');
        }
        if (j.safety_check_timeout_at) {
          setDeviationTimeoutAt(j.safety_check_timeout_at);
        }
        if (['ACTIVE', 'DEVIATION_CHECK', 'CONNECTION_LOST'].includes(j.state)) {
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
    const orig = oStr.split(',').map((s) => parseFloat(s.trim()));
    const dst = dStr.split(',').map((s) => parseFloat(s.trim()));
    if (orig.some(Number.isNaN) || dst.some(Number.isNaN)) {
      setStatusMessage('Invalid coordinates format. Expected: lat, lon');
      return;
    }

    setLoadingRoutes(true);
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
        setStatusMessage('Could not compute routes. Verify backend status.');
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
        setGpsStatus({
          loading: false,
          lat: latitude,
          lon: longitude,
          accuracy_m: Math.round(accuracy),
          error: '',
          isManual: false,
        });
        requestRouteComparison(coordStr, dest, hour);
      },
      (err) => {
        const deniedMsg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Live journey monitoring requires device GPS access. Retry permission or choose a manual starting point below.'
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
      setShowAuthModal(true);
      return;
    }
    setConsentConfirmed(false);
    setShowSetupModal(true);
    requestBrowserGps();
    loadContacts();
  }

  async function confirmAndStartJourney(e) {
    e.preventDefault();
    const origParts = origin.split(',').map((s) => parseFloat(s.trim()));
    const destParts = dest.split(',').map((s) => parseFloat(s.trim()));
    if (origParts.some(Number.isNaN) || destParts.some(Number.isNaN)) {
      setStatusMessage('Please enter valid origin and destination coordinates.');
      return;
    }

    try {
      const created = await apiFetch('/api/journeys', {
        method: 'POST',
        body: JSON.stringify({
          start_lat: origParts[0],
          start_lon: origParts[1],
          start_accuracy_m: gpsStatus.isManual ? null : gpsStatus.accuracy_m || 20,
          start_is_manual: gpsStatus.isManual,
          dest_lat: destParts[0],
          dest_lon: destParts[1],
          dest_label: destLabel,
          route_label: selectedRoute === 'safest' ? 'lower_predicted_risk' : 'shortest',
          travel_hour: hour,
          consent_confirmed: consentConfirmed,
          notify_contacts_on_arrival: notifyOnArrival,
        }),
      });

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
  }

  function startGpsWatch(journeyId, highAccuracy = true) {
    stopGpsWatch();
    if (!navigator.geolocation) return;

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastSentTimeRef.current < adaptiveIntervalMsRef.current) return;
        lastSentTimeRef.current = now;

        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        lastPositionRef.current = { lat: latitude, lon: longitude, accuracy_m: accuracy };
        updateUserMarker(latitude, longitude);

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
          if (res.arrival_detected) {
            setShowArrivalModal(true);
          }
        } catch (err) {
          if (err.status !== 409) {
            setStatusMessage(err.message);
          }
        }
      },
      (err) => {
        setStatusMessage(`GPS watch interrupted: ${err.message}`);
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: 3000,
        timeout: 15000,
      }
    );
  }

  function stopGpsWatch() {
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
      setStatusMessage('Safety confirmed. Route recalculated from current GPS.');
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          applyConfirm(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy).catch((e) =>
            setStatusMessage(e.message)
          ),
        () => {
          const fallback = lastPositionRef.current || {
            lat: activeJourney.start_lat,
            lon: activeJourney.start_lon,
            accuracy_m: 25,
          };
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
    try {
      const pos = lastPositionRef.current;
      const res = await apiFetch(`/api/journeys/${activeJourney.id}/report-danger`, {
        method: 'POST',
        body: JSON.stringify(pos ? { latitude: pos.lat, longitude: pos.lon } : {}),
      });
      setActiveJourney(res.journey);
      setDeviationTimeoutAt(null);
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
      const res = await fetch('/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: reportCategory,
          lat: coords[0],
          lon: coords[1],
          description: reportDesc,
        }),
      });
      if (res.ok) {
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
  const verifiedContacts = contacts.filter((c) => c.verified);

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
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Recommended Safe Route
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
            className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-lg p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white">Confirm Safe Journey Setup</h3>
              <button type="button" onClick={() => setShowSetupModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1.5">
              <div className="font-semibold text-white flex items-center justify-between">
                <span>1. Starting Location</span>
                <button
                  type="button"
                  onClick={requestBrowserGps}
                  className="text-blue-400 hover:underline cursor-pointer"
                >
                  Retry GPS
                </button>
              </div>
              {gpsStatus.loading && <p className="text-slate-400">Requesting device GPS location...</p>}
              {gpsStatus.error && (
                <div className="space-y-1.5">
                  <p className="text-amber-300">{gpsStatus.error}</p>
                  <button
                    type="button"
                    onClick={() => setGpsStatus((g) => ({ ...g, isManual: true, error: '' }))}
                    className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                  >
                    Use Manual Starting Point (Not Live GPS)
                  </button>
                </div>
              )}
              {gpsStatus.lat && !gpsStatus.isManual && (
                <p className="text-emerald-400 font-mono">
                  Live GPS acquired: {gpsStatus.lat.toFixed(5)}, {gpsStatus.lon.toFixed(5)} (~{gpsStatus.accuracy_m}m accuracy)
                </p>
              )}
              {gpsStatus.isManual && (
                <p className="text-amber-300">
                  Manual starting point selected ({origin}) — not live GPS.
                </p>
              )}
            </div>

            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1">
              <div className="font-semibold text-white">2. Destination &amp; Route</div>
              <p className="text-slate-300">
                {destLabel} ({dest})
              </p>
              {safest && (
                <p className="text-slate-400">
                  Selected: {selectedRoute === 'safest' ? 'Recommended Safe Route' : 'Shortest Route'} (
                  {(
                    (selectedRoute === 'safest' ? safest : shortest)?.total_distance_m / 1000
                  ).toFixed(2)}{' '}
                  km, ~
                  {Math.round(
                    ((selectedRoute === 'safest' ? safest : shortest)?.estimated_duration_s || 0) / 60
                  )}{' '}
                  min)
                </p>
              )}
            </div>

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
                I understand and authorize live journey monitoring and automatic emergency escalation if I do not respond to a route deviation safety check.
              </span>
            </label>

            <button
              type="submit"
              disabled={!consentConfirmed || (!gpsStatus.lat && !gpsStatus.isManual)}
              className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-semibold text-white cursor-pointer"
            >
              Confirm &amp; Start Monitoring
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
                Your location appears to be away from your planned route. Are you safe?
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
