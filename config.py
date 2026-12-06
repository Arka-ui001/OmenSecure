"""Configuration for the AI-Based Urban Women Safety Intelligence Platform.

Any city can be targeted by changing ACTIVE_CITY or adding an entry to CITIES.
"""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_RAW_DIR = BASE_DIR / "data" / "raw"
DATA_PROCESSED_DIR = BASE_DIR / "data" / "processed"

# Active city for the prototype. Change this key to switch cities on GitHub.
ACTIVE_CITY = "durgapur"

CITIES = {
    "durgapur": {
        "display_name": "Durgapur, West Bengal",
        "osm_query": "Durgapur, West Bengal, India",
        "ncrb_geo_level": "state",  # Durgapur is not in NCRB Table 3B.2 (19 metro cities)
        "ncrb_geo_name": "West Bengal",
        "h3_resolution": 8,
    },
    "kolkata": {
        "display_name": "Kolkata, West Bengal",
        "osm_query": "Kolkata, West Bengal, India",
        "ncrb_geo_level": "city",
        "ncrb_geo_name": "Kolkata (West Bengal)",
        "h3_resolution": 8,
    },
}

# Weights for physical/environmental road-segment risk (sum = 1.0)
RISK_WEIGHTS = {
    "road_isolation": 0.30,
    "help_distance": 0.30,
    "poi_sparsity": 0.20,
    "lighting_penalty": 0.20,
}

# Public-space crime categories from NCRB (excluding domestic/indoor crimes for route scoring)
PUBLIC_SPACE_CRIME_KEYWORDS = [
    "Rape",
    "Attempt to Commit Rape",
    "Kidnapping",
    "Assault on Women with Intent to Outrage her Modesty",
    "Insult to the Modesty of Women",
]
