"""Synthetic reference data: payers, providers, procedures, denial reasons.

Every name and code is invented for ClaimQuest. Any resemblance to a real
payer, provider, NPI or CPT code is coincidental; procedure codes use a
CQ-prefixed synthetic namespace so they can never collide with real CPT codes.
"""
from __future__ import annotations

PAYERS = [
    # name, type, base_denial_rate, avg_processing_days
    ("Northgate Mutual", "commercial", 0.091, 14.2),
    ("Meridian Health Plan", "commercial", 0.118, 16.8),
    ("Cascade Blue", "commercial", 0.074, 12.5),
    ("Allegiant Health", "commercial", 0.143, 18.9),
    ("Semora Medicare Advantage", "medicare_advantage", 0.104, 15.6),
    ("Tidewater Medicaid Managed", "medicaid_managed", 0.157, 21.3),
    ("Harborline Employee Trust", "self_funded", 0.068, 11.4),
    ("Brightpath Exchange", "marketplace", 0.126, 17.7),
]

SPECIALTIES = [
    "Family Medicine", "Internal Medicine", "Cardiology", "Orthopedics",
    "Radiology", "Emergency Medicine", "Behavioral Health", "Physical Therapy",
    "Laboratory", "Ambulatory Surgery", "Pediatrics", "OB-GYN",
]

STATES = ["NJ", "NY", "PA", "CT", "DE", "MD", "MA", "VA"]

PROVIDER_NAMES = [
    "Ridgeline Family Care", "Hoboken Primary Associates", "Meridian Internal Medicine",
    "Garden State Cardiology", "Palisades Heart Group", "Summit Orthopedic Center",
    "Ironbound Sports Medicine", "Liberty Imaging Partners", "Northfield Radiology",
    "Bayonne Emergency Physicians", "Harborview Emergency Care", "Riverbend Behavioral Health",
    "Cedar Grove Counseling", "Momentum Physical Therapy", "Restore Rehab Group",
    "Precision Diagnostics Lab", "TruePath Laboratory", "Seaside Ambulatory Surgery",
    "Eastpoint Surgical Center", "Maplewood Pediatrics", "Brookside Children's Care",
    "Willowbrook OB-GYN", "Harbor Women's Health", "Clinton Family Practice",
    "Westfield Internal Medicine", "Princeton Cardiac Care", "Red Bank Orthopedics",
    "Shoreline Imaging", "Metro Emergency Group", "Anchor Behavioral Wellness",
    "Fairfield Therapy Center", "Clearview Diagnostics", "Atlantic Surgical Suites",
    "Rahway Primary Care", "Montclair Medical Group", "Livingston Heart Institute",
    "Wayne Orthopedic Associates", "Paramus Imaging Center", "Secaucus Urgent Care",
    "Kearny Family Health", "Teaneck Medical Partners", "Fort Lee Radiology",
]

# code, description, category, typical_charge, prior_auth_likelihood, denial_propensity
PROCEDURES = [
    ("CQ1001", "Office visit, established patient, low complexity", "Evaluation & Management", 145, 0.02, 0.06),
    ("CQ1002", "Office visit, established patient, moderate complexity", "Evaluation & Management", 230, 0.02, 0.07),
    ("CQ1003", "Office visit, new patient, moderate complexity", "Evaluation & Management", 320, 0.03, 0.08),
    ("CQ1004", "Annual preventive visit, adult", "Preventive", 260, 0.01, 0.05),
    ("CQ1005", "Annual preventive visit, child", "Preventive", 210, 0.01, 0.04),
    ("CQ1010", "Emergency department visit, moderate severity", "Emergency", 780, 0.02, 0.10),
    ("CQ1011", "Emergency department visit, high severity", "Emergency", 1650, 0.04, 0.12),
    ("CQ1020", "Chest X-ray, 2 views", "Imaging", 190, 0.02, 0.06),
    ("CQ1021", "MRI knee without contrast", "Imaging", 1150, 0.72, 0.19),
    ("CQ1022", "MRI lumbar spine without contrast", "Imaging", 1280, 0.78, 0.22),
    ("CQ1023", "CT abdomen with contrast", "Imaging", 980, 0.55, 0.14),
    ("CQ1024", "Mammogram, screening, bilateral", "Imaging", 340, 0.01, 0.05),
    ("CQ1025", "Ultrasound, abdominal", "Imaging", 420, 0.18, 0.09),
    ("CQ1030", "Comprehensive metabolic panel", "Laboratory", 85, 0.01, 0.05),
    ("CQ1031", "Lipid panel", "Laboratory", 48, 0.01, 0.04),
    ("CQ1032", "Complete blood count", "Laboratory", 42, 0.01, 0.04),
    ("CQ1033", "Hemoglobin A1c", "Laboratory", 55, 0.01, 0.04),
    ("CQ1034", "Thyroid stimulating hormone", "Laboratory", 68, 0.01, 0.05),
    ("CQ1035", "Vitamin D, 25-hydroxy", "Laboratory", 92, 0.03, 0.09),
    ("CQ1036", "Genetic panel, hereditary cardiac", "Laboratory", 2400, 0.85, 0.28),
    ("CQ1040", "Knee arthroscopy with meniscectomy", "Surgery", 6800, 0.88, 0.16),
    ("CQ1041", "Carpal tunnel release", "Surgery", 3200, 0.62, 0.11),
    ("CQ1042", "Cataract extraction with lens implant", "Surgery", 4100, 0.48, 0.08),
    ("CQ1043", "Inguinal hernia repair", "Surgery", 5400, 0.55, 0.10),
    ("CQ1044", "Lumbar discectomy", "Surgery", 12400, 0.92, 0.21),
    ("CQ1045", "Colonoscopy with biopsy", "Surgery", 2350, 0.22, 0.08),
    ("CQ1046", "Upper endoscopy", "Surgery", 1980, 0.28, 0.09),
    ("CQ1050", "Physical therapy session, 45 min", "Therapy", 145, 0.25, 0.12),
    ("CQ1051", "Physical therapy evaluation", "Therapy", 210, 0.18, 0.09),
    ("CQ1052", "Occupational therapy session", "Therapy", 155, 0.28, 0.12),
    ("CQ1053", "Chiropractic manipulation", "Therapy", 95, 0.15, 0.16),
    ("CQ1060", "Psychotherapy, 45 min", "Behavioral Health", 180, 0.08, 0.14),
    ("CQ1061", "Psychotherapy, 60 min", "Behavioral Health", 235, 0.08, 0.14),
    ("CQ1062", "Psychiatric diagnostic evaluation", "Behavioral Health", 340, 0.10, 0.13),
    ("CQ1063", "Substance use intensive outpatient session", "Behavioral Health", 260, 0.42, 0.21),
    ("CQ1070", "Echocardiogram with Doppler", "Imaging", 890, 0.32, 0.10),
    ("CQ1071", "Cardiac stress test", "Imaging", 620, 0.38, 0.11),
    ("CQ1072", "Holter monitor, 48 hour", "Imaging", 410, 0.15, 0.08),
    ("CQ1080", "Home sleep apnea test", "Laboratory", 480, 0.52, 0.18),
    ("CQ1081", "Pulmonary function test", "Laboratory", 240, 0.12, 0.07),
    ("CQ1090", "Vaginal delivery, uncomplicated", "Surgery", 8900, 0.05, 0.06),
    ("CQ1091", "Cesarean delivery", "Surgery", 14200, 0.08, 0.07),
    ("CQ1092", "Childhood immunization visit", "Preventive", 165, 0.01, 0.04),
    ("CQ1093", "Influenza vaccination", "Preventive", 55, 0.01, 0.03),
    ("CQ1094", "Shingles vaccination", "Preventive", 210, 0.06, 0.07),
    ("CQ1095", "Colonoscopy, screening", "Preventive", 1850, 0.12, 0.06),
    ("CQ1096", "Skin lesion excision", "Surgery", 720, 0.18, 0.10),
    ("CQ1097", "Joint injection, knee", "Therapy", 340, 0.35, 0.13),
    ("CQ1098", "Epidural steroid injection", "Therapy", 1150, 0.68, 0.19),
    ("CQ1099", "Telehealth visit, established patient", "Evaluation & Management", 120, 0.02, 0.09),
    ("CQ1100", "Diabetes education session", "Therapy", 130, 0.05, 0.08),
    ("CQ1101", "Nutrition counseling visit", "Therapy", 110, 0.04, 0.10),
    ("CQ1102", "Allergy testing, panel", "Laboratory", 380, 0.22, 0.12),
    ("CQ1103", "Bone density scan (DEXA)", "Imaging", 290, 0.08, 0.06),
    ("CQ1104", "EKG, routine", "Laboratory", 95, 0.01, 0.04),
    ("CQ1105", "Wound care session", "Therapy", 260, 0.24, 0.11),
    ("CQ1106", "Speech therapy session", "Therapy", 165, 0.30, 0.13),
    ("CQ1107", "Hearing evaluation", "Laboratory", 175, 0.06, 0.07),
    ("CQ1108", "Glaucoma screening", "Preventive", 140, 0.03, 0.05),
    ("CQ1109", "Sleep study, in-lab", "Laboratory", 1890, 0.74, 0.20),
    ("CQ1110", "Infusion therapy, biologic, per session", "Therapy", 3200, 0.82, 0.17),
    ("CQ1111", "PET scan, oncologic", "Imaging", 4600, 0.90, 0.24),
]

# code, category, description, root_cause, recommended_action
DENIAL_REASONS = [
    ("CQE01", "Eligibility", "Member coverage not active on date of service",
     "Coverage terminated or plan changed before the date of service; front-desk eligibility check ran against stale data.",
     "Verify eligibility within 24h of service and re-check on the day of the visit; flag terminated plans at scheduling."),
    ("CQE02", "Eligibility", "Member not found in payer system",
     "Subscriber ID entered with a typo or the member changed payers.",
     "Capture a photo of the insurance card and validate the subscriber ID format before submission."),
    ("CQA01", "Authorization", "Prior authorization required but not obtained",
     "Procedure requires prior auth and the referral team did not submit before the service date.",
     "Use a prior-auth worklist keyed on procedure code; block scheduling until auth number is on file."),
    ("CQA02", "Authorization", "Prior authorization expired",
     "Service rendered after the auth validity window closed.",
     "Track auth expiry dates and alert schedulers 7 days before lapse."),
    ("CQA03", "Authorization", "Referral missing for specialist visit",
     "HMO plan requires PCP referral; claim submitted without referral number.",
     "Require referral capture at check-in for gatekeeper plans."),
    ("CQC01", "Coding", "Procedure code inconsistent with diagnosis",
     "Diagnosis does not support the billed procedure per payer edits.",
     "Add claim-scrubber edits pairing top procedure/diagnosis mismatches before submission."),
    ("CQC02", "Coding", "Missing or invalid modifier",
     "Modifier required for bilateral or repeat procedure was omitted.",
     "Update charge master rules for procedures that commonly need modifiers."),
    ("CQC03", "Coding", "Unbundling of services",
     "Components billed separately that the payer bundles into one code.",
     "Review NCCI-style bundling edits for the top 10 unbundled pairs."),
    ("CQD01", "Documentation", "Medical records do not support service billed",
     "Documentation request returned incomplete or unsigned notes.",
     "Standardize note templates for high-scrutiny procedures and audit 20 charts per month."),
    ("CQD02", "Documentation", "Missing operative report",
     "Surgical claim submitted without the operative report attachment.",
     "Attach operative reports at coding, not at appeal; add a hard stop for surgical claims."),
    ("CQT01", "Timely Filing", "Claim filed after payer deadline",
     "Claim sat in a rejected queue past the filing limit.",
     "Work rejections daily and escalate claims older than 60 days."),
    ("CQP01", "Duplicate", "Duplicate claim submission",
     "Same service resubmitted while the original was still in process.",
     "Suppress resubmission within the payer's normal processing window."),
    ("CQM01", "Medical Necessity", "Service not considered medically necessary",
     "Payer policy does not cover the service for the documented diagnosis.",
     "Check payer medical policy before scheduling high-propensity procedures; document medical necessity criteria in the note."),
    ("CQM02", "Medical Necessity", "Level of care not supported",
     "Inpatient or high-acuity level billed where the payer found observation appropriate.",
     "Use utilization-review criteria at admission and document intensity of service."),
    ("CQB01", "Coordination of Benefits", "Other insurance primary",
     "Member has another plan that is primary; COB information missing.",
     "Ask about other coverage at registration each visit and update COB fields."),
    ("CQB02", "Coordination of Benefits", "COB information inconsistent with payer record",
     "Payer's COB file conflicts with what registration captured.",
     "Run monthly COB reconciliation with the top two payers."),
]

AGE_BANDS = ["0-17", "18-34", "35-49", "50-64", "65+"]
AGE_BAND_WEIGHTS = [0.16, 0.22, 0.24, 0.22, 0.16]

PLAN_TYPES = ["HMO", "PPO", "EPO", "HDHP", "POS"]

SUBMISSION_CHANNELS = ["electronic", "portal", "paper"]
SUBMISSION_CHANNEL_WEIGHTS = [0.82, 0.13, 0.05]

FEATURES_TRACKED = [
    "dashboard", "claims_explorer", "denial_analytics", "risk_predictions",
    "simulator", "assistant", "insights",
]

SYNTHETIC_ACCOUNTS = [
    "Ridgeline Medical Group", "Harborview Health Network", "Garden State Physicians",
    "Northfield Care Alliance", "Bayonne Community Health", "Summit Regional Clinics",
    "Riverbend Wellness Partners", "Liberty Coast Medical",
]
