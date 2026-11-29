# Exploratory Data Analysis (seed-42 dataset, 52,000 claims)

Numbers below are computed from the seeded database (2026-11-29); regenerate
any of them with the SQL in `docs/eda-queries.sql` or the API endpoints.

## Headline
- 52,000 claims, Dec 2024 - Nov 2026; 9,082 denied (17.7% of decided claims),
  555 pending. The dataset's denial rate is intentionally at the high end so
  denial workflows are dense enough to demo.
- $35.0M charged, $22.5M paid; paid claims collect ~79.5% of charges on average.
- Average adjudication time: 15.4 days from receipt.

## What drives denials (generator design visible in the data)
- **Prior-auth gaps are the strongest lever**: claims missing a required auth
  deny at 32.6% vs 17.3% for all others.
- **Payer behavior diverges sharply**: Tidewater Medicaid Managed denies 22.4%
  (worst rate); Meridian Health Plan denies the most by volume (1,708).
- **Category mix**: Therapy (20.5%) and Preventive (20.1%) carry the highest
  category denial rates — both contain the payers' scrutiny categories.
- **Submission channel**: paper 17.6% vs electronic 17.4% — a small effect now
  that provider and auth effects dominate (channel matters less than lore says).
- **Top single reason**: "Member not found in payer system" (817 denials) —
  an eligibility-data problem, consistent with its recorded front-desk reason label.

## Shape checks used to design the UI
- Volume grows ~2%/month with a January/March peak and summer trough, so trend
  charts carry a 24-month axis and the dashboard compares equal-length periods.
- Charges are heavily right-skewed (lab tests to surgeries), so the model uses
  log-charge and the UI formats with compact $ notation.
- Pending claims concentrate in the last ~2 weeks of the window; the explorer's
  default sort (service date desc) surfaces them first.

## Implications carried into the product
1. Root-cause grouping matters more than raw reason codes → denial analytics
   leads with recorded reason labels and attaches recoverable-dollar estimates.
2. Auth gaps are preventable and high-value → simulator defaults highlight
   Eligibility and Authorization sliders.
3. Payer comparisons need rate AND volume → payer table shows both; the
   assistant answers "worst payer" with rate and volume separately.
