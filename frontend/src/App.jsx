import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import SOSModal from './components/SOSModal';
import HomePage from './pages/HomePage';
import MapPage from './pages/MapPage';
import AdminPage from './pages/AdminPage';
import TermsPage from './pages/TermsPage';
import PrivacyPage from './pages/PrivacyPage';

function AppShell() {
  const [sosOpen, setSosOpen] = useState(false);
  const [sosPayload, setSosPayload] = useState({ coords: null, escalationResult: null });
  const location = useLocation();
  const isDarkRoute = location.pathname === '/map' || location.pathname === '/admin';

  function handleTriggerSOS(payload = {}) {
    setSosPayload({
      coords: payload?.coords || null,
      escalationResult: payload?.escalationResult || null,
    });
    setSosOpen(true);
  }

  return (
    <div className={`min-h-screen flex flex-col ${isDarkRoute ? 'bg-slate-950' : 'bg-[#FCFCFA]'}`}>
      <Navbar onTriggerSOS={() => handleTriggerSOS()} />
      <main className="flex-1 flex flex-col">
        <Routes>
          <Route path="/" element={<HomePage onTriggerSOS={() => handleTriggerSOS()} />} />
          <Route path="/map" element={<MapPage onTriggerSOS={handleTriggerSOS} />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
        </Routes>
      </main>
      <Footer onTriggerSOS={() => handleTriggerSOS()} />
      <SOSModal
        open={sosOpen}
        onClose={() => setSosOpen(false)}
        coords={sosPayload.coords}
        escalationResult={sosPayload.escalationResult}
      />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
