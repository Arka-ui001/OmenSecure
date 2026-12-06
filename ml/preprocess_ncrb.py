"""Preprocess NCRB 2023 State/UT (Table 3A.2) and City (Table 3B.2) CSVs.

Preserves geographical granularity:
- Filters out summary rows (Total State(S), Total UT(S), Total All India, Total Cities).
- Uses Rate (R) per 100,000 female population rather than raw Incidence (I).
- Computes a normalized [0, 1] regional public-space crime baseline for each State/UT and City.
"""

import json
from pathlib import Path
import pandas as pd

from config import DATA_RAW_DIR, DATA_PROCESSED_DIR, PUBLIC_SPACE_CRIME_KEYWORDS

SUMMARY_LABELS = {
    "total state (s)",
    "total state(s)",
    "total ut (s)",
    "total ut(s)",
    "total all india",
    "total cities",
}


def _find_rate_columns(columns: list[str]) -> tuple[list[str], str | None]:
    """Return public-space rate columns and the total IPC+SLL rate column."""
    rate_cols = [c for c in columns if "- R -" in c or c.strip().endswith("- R")]
    public_cols = [
        c for c in rate_cols
        if any(kw.lower() in c.lower() for kw in PUBLIC_SPACE_CRIME_KEYWORDS)
        and "total" in c.lower()
    ]
    total_col = next(
        (c for c in rate_cols if "total crime against women" in c.lower()),
        None,
    )
    return public_cols, total_col


def _process_table(csv_path: Path, name_col: str, geo_level: str) -> dict:
    df = pd.read_csv(csv_path)
    df.columns = [c.strip() for c in df.columns]

    if name_col not in df.columns:
        raise ValueError(f"Expected column '{name_col}' in {csv_path.name}")

    df[name_col] = df[name_col].astype(str).str.strip()
    df = df[~df[name_col].str.lower().isin(SUMMARY_LABELS)].copy()

    public_cols, total_col = _find_rate_columns(list(df.columns))
    if not public_cols and not total_col:
        raise ValueError(f"No Rate (- R -) columns found in {csv_path.name}")

    for col in public_cols + ([total_col] if total_col else []):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)

    df["public_space_rate_sum"] = df[public_cols].sum(axis=1) if public_cols else df[total_col]
    max_rate = max(df["public_space_rate_sum"].max(), 1e-6)
    df["normalized_prior"] = (df["public_space_rate_sum"] / max_rate).round(4)

    records = {}
    for _, row in df.iterrows():
        records[row[name_col]] = {
            "geo_level": geo_level,
            "source_file": csv_path.name,
            "total_crime_rate_per_100k": float(row[total_col]) if total_col else None,
            "public_space_rate_sum": round(float(row["public_space_rate_sum"]), 2),
            "normalized_prior": float(row["normalized_prior"]),
        }
    return records


def main() -> None:
    DATA_PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    priors = {"state": {}, "city": {}}

    state_csv = DATA_RAW_DIR / "NCRB_CII_2023_Table_3A.2_0.csv"
    city_csv = DATA_RAW_DIR / "NCRB_CII_2023_Table_3B.2_0.csv"

    if state_csv.exists():
        priors["state"] = _process_table(state_csv, "State/UT", "state")
        print(f"Processed {len(priors['state'])} states/UTs from {state_csv.name}")
    else:
        print(f"[WARN] Missing {state_csv}. Place NCRB CSVs in {DATA_RAW_DIR}")

    if city_csv.exists():
        priors["city"] = _process_table(city_csv, "City", "city")
        print(f"Processed {len(priors['city'])} cities from {city_csv.name}")
    else:
        print(f"[WARN] Missing {city_csv}. Place NCRB CSVs in {DATA_RAW_DIR}")

    out_path = DATA_PROCESSED_DIR / "ncrb_priors.json"
    out_path.write_text(json.dumps(priors, indent=2), encoding="utf-8")
    print(f"Saved NCRB priors -> {out_path}")


if __name__ == "__main__":
    main()
