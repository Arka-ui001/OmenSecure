# AI-Based Urban Women Safety Intelligence & Emergency Assistance Platform

A city-agnostic, open-source women safety intelligence platform configured for **Durgapur, West Bengal** (with seamless scalability to any city via `config.py`).

Both the **User App** and the **Admin Dashboard** are provided as interactive web applications, backed by a FastAPI service.

---

## 🌟 Architecture & Web Interfaces

### 1. User Web Application (`/`)
- **Interactive Durgapur Safety Map:** Visualizes comparative risk scores across H3 spatial zones and OpenStreetMap safety POIs (Police Stations, Hospitals, Transit hubs).
- **Safe Journey Mode:**
  - Route safety analysis comparing **Shortest Distance** vs. **Recommended Lower-Risk Route**.
  - Dynamic time-of-day weighting (elevated lighting penalty between 8 PM and 5 AM).
  - Live journey progress simulator with segment-by-segment risk tracking.
  - Interactive **Route Deviation Alert**: *"You have moved away from your planned route. Are you okay? [I'm Safe] [Continue] [I'm in Emergency]"*.
  - Safe Arrival confirmation dialog upon reaching the destination.
- **Independent Emergency SOS:** Instant 1-click modal broadcasting live GPS coordinates to Trusted Contacts with direct emergency dialers for 112 (Police) and 102 (Ambulance).
- **Incident Reporting:** Pinpoint incidents directly on the map across categories (Eve Teasing, Stalking, Poor Lighting, Unsafe Crowd) to submit into the Admin validation queue.

### 2. Admin Intelligence Dashboard (`/admin`)
- **KPI Metrics:** Live counters for Total Reports, Pending Reviews, Validated Incidents, HDBSCAN Hotspots, and Statistical Anomalies.
- **User Incident Management Queue:** Full administrative review workflow (`Pending` → `Validated` / `Rejected` / `Duplicate` / `Flagged`). Only **Validated** reports become trusted inputs for safety models.
- **Crime Hotspot Surveillance (HDBSCAN):** Automatically clusters validated incident coordinates into spatial risk zones.
- **Rate Anomaly Radar:** Modified Z-Score (using Median Absolute Deviation - MAD) to detect abnormal report surges.
- **Official NCRB 2023 Baseline:** Transparent display of West Bengal regional rates (`Table 3A.2`), adhering to geographical provenance without fabricating street-level figures.

---

## 🚀 Quickstart & Setup

### 1. Virtual Environment & Dependencies
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 2. (Optional) Run Real OSM & NCRB Processing Pipeline
Place your 6 NCRB CSVs into `data/raw/` and run:
```powershell
python -m ml.preprocess_ncrb
python -m ml.fetch_osm
python -m ml.risk_engine
```
*(Note: If you run the web server before executing this offline pipeline, the API automatically uses built-in Durgapur safety POIs and an initial safety grid so you can test both web portals immediately!)*

### 3. Launch the Web Platform
```powershell
uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
```
- **User Portal:** Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/)
- **Admin Dashboard:** Open [http://127.0.0.1:8000/admin](http://127.0.0.1:8000/admin)
- **API Docs:** Open [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
