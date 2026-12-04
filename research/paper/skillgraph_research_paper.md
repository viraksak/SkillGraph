# SkillGraph: An Explainable Knowledge Graph-Based Framework for Career-Oriented Skill Gap Analysis and Learning Path Recommendation

**Authors:** Member 01 (`viraksak` / Data Science & NLP Lead) & Member 02 (`Chheangdaravichea` / Recommendation & Product Lead)  
**Repository:** `https://github.com/viraksak/SkillGraph`  
**Status:** Milestone 4 Research Paper Draft (Reproducible Local NLP & Graph Pipeline)

---

## Abstract

University students often lack a transparent view of how their coursework skills align with industry job requirements. We present **SkillGraph**, an explainable, reproducible framework that extracts and normalizes technical and transversal competencies from job postings and university syllabi, structures them into a provenance-backed Knowledge Graph, and computes personalized, 7-part explainable learning path recommendations without relying on paid external LLM APIs. Across a `2,000`-posting synthetic benchmark (`20` countries, `15` industries, `53` occupations, `230` canonical skills), a `50`-record human-reviewed annotation sample (`530` spans), `100` real public job postings, and `13` real university computer science courses, our dependency-parse negation-aware `SpacySkillExtractor` achieves **`F1 = 0.9571`** (`95%` bootstrap CI `[0.9388, 0.9723]`) on the human-reviewed sample, filters **`26`** negated/prohibited mentions in real job descriptions (McNemar $\chi^2 = 47.7794, p < 0.0001$ vs. clause regex), and reveals a **`16.67%` (`14/84`)** curriculum-to-market skill coverage gap.

---

## 1. Introduction & Research Questions

Bridging higher-education curricula and labor-market demand requires more than black-box keyword matching. Simple string matching conflates negated requirements (*"not required"*), misses surface aliases (*"NLP"*, *"PyTorch"*), and treats statistical co-occurrence as pedagogical prerequisites. SkillGraph addresses four formal research questions:

- **RQ1:** How well can deterministic and dependency-aware NLP techniques extract and normalize technical skills from unstructured job descriptions?
- **RQ2:** How can a Knowledge Graph represent the relationships between occupations, skills, categories, and verified curriculum prerequisites?
- **RQ3:** How much does graph-based multi-occupation gap analysis improve skill gap identification compared with plain keyword matching?
- **RQ4:** How well can transparent linear priority scoring $P(s)$ produce explainable learning pathways that students can inspect and understand?

---

## 2. Data Collection, Provenance & Skill Taxonomy

SkillGraph strictly separates synthetic benchmark data from real-world pilot data:

1. **Synthetic Benchmark Corpus (`data/processed/global_jobs_cleaned.csv`):** `2,000` postings across `20` countries (`100` each), `15` industries, and `53` occupations mapped to candidate ISCO-08 codes, with `230` canonical skills (`18` categories, `8` skill types) and `21,714` annotated mentions.
2. **Human Reference Sample (`data/annotations/human_annotation_sample_50.json`):** `50` records (`530` spans) independently reviewed by both team members (`viraksak`: `249` spans; `vichea`: `281` spans), yielding `405` `APPROVED`, `108` `UNCERTAIN`, and `17` `UNRESOLVED_CANONICAL` labels.
3. **Real-World Job Postings Pilot (`data/raw/real_job_postings.csv`):** `100` public job postings with `source_url` and `collected_at` provenance.
4. **Real University Curriculum (`data/raw/real_university_majors.csv`, `data/raw/real_university_courses.csv`):** `1` major (`MAJ_STANFORD_CS`) and `13` courses with explicit prerequisite links, validated via `CurriculumIngestionPipeline` (producing `24` extracted course-skill rows, `15` unique canonical skills, and `29` verified `PREREQUISITE_OF` skill edges).

---

## 3. Methodology

### 3.1 Offset-Preserving Preprocessing & Negation-Aware Extraction
`TextPreprocessor` segments postings into `required`, `preferred`, `responsibilities`, and `overview` sections while preserving character offsets. We benchmark two extractors (`models/skill_extraction/`):
- **Method A (`DictionarySkillExtractor`):** Boundary-aware regular expressions with clause-scoped negation filtering.
- **Method B (`SpacySkillExtractor`):** Token-aware `spacy.PhraseMatcher` paired with dependency-parse negation detection (`spacy_dependency_parser`) to exclude `negated_requirement` and `excluded_or_prohibited` mentions.

### 3.2 Knowledge Graph Construction (`scripts/build_graph.py`)
`SkillGraphBuilder` constructs `2,336` active nodes and `31,503` active edges across `Skill`, `SkillCategory`, `Occupation`, `Industry`, `Country`, and `JobPosting`, distinguishing `REQUIRES_SKILL` from `PREFERS_SKILL` and explicitly tagging `CO_OCCURS_WITH` as `statistical_co_occurrence_not_prerequisite`.

### 3.3 Explainable Priority Scoring & Learning Paths (`models/recommendation/gap_engine.py`)
Missing or partially demonstrated skills are ranked using a transparent linear model:

$$P(s) = \frac{\alpha G(s) + \beta O(s) + \gamma D(s)}{\alpha + \beta + \gamma}$$

where $G(s)$ captures target-occupation demand and remaining proficiency gap, $O(s)$ captures cross-occupation mobility across all `53` roles (`MultiOccupationAnalyzer`), and $D(s)$ captures verified curriculum prerequisite centrality (`VERIFIED_CURRICULUM_PREREQUISITE_DAG` when curriculum data is loaded, or explicitly flagged `UNAVAILABLE_NO_VERIFIED_PREREQUISITE_GRAPH` otherwise). Every recommendation outputs a **7-part structured explanation** (`why_identified`, `occupation_requirement_role`, `student_profile_status`, `importance_assessment`, `multi_occupation_relevance`, `priority_calculation`, `supporting_evidence`).

---

## 4. Experimental Results

### 4.1 Human-Reference Span Evaluation (`50` Records, `530` Spans)
- **Human-Reviewed Span Benchmark (`evaluate_member1_real_data.py`):** Both `SpacySkillExtractor` and `DictionarySkillExtractor` achieved `TP = 513`, `FP = 46`, `FN = 0` (**`Precision = 0.9177`, `Recall = 1.0000`, `F1 = 0.9571`**).
- **1,000-Resample Document Bootstrap 95% CI (`run_member1_statistics.py`):**
  - Precision 95% CI: `[0.8846, 0.9462]`
  - Recall 95% CI: `[1.0000, 1.0000]`
  - F1 95% CI: `[0.9388, 0.9723]`
- **Strict Approved-Only Baseline (`evaluate_skill_extraction.py`):** Against `405` `APPROVED` spans, `DictionarySkillExtractor` achieved Micro `P = 0.7245, R = 1.0000, F1 = 0.8402` (`TP = 405, FP = 154, FN = 0`).

### 4.2 Real-World Negation Ablation & Curriculum Coverage (`100` Postings + `13` Courses)
- **Negation Filtering:** On `100` real postings, `SpacySkillExtractor` filtered **`26`** negated/prohibited mentions (`981` raw -> `955` positive), while `DictionarySkillExtractor` filtered **`84`** (`1,020` -> `936`). McNemar's paired test confirmed a statistically significant difference ($\chi^2 = 47.7794, p < 0.0001$). Extractor skill-frequency agreement across `85` shared skills was `Pearson r = 0.9940`, `Spearman rho = 0.9803`.
- **Curriculum-to-Market Gap:** The `13` CS courses covered **`14 / 84` (`16.67%`)** unique real-job skills, with top missing technical skills including `React` (`59` mentions), `Amazon Web Services` (`28`), `Microsoft Azure` (`23`), `TypeScript` (`18`), and `CI/CD` (`16`).

### 4.3 Priority Weight, Prerequisite & Domain-Filter Ablations (`ablation_summary.json`)
Across `5` target data/engineering occupations:
- Filtering spoken `Language` skills removed up to `2` non-technical items from the top-10 list for `Data Analyst`, ensuring technical competencies rank first.
- Weight sensitivity across `target_gap_focused` (`0.85/0.15`) vs. `cross_role_mobility` (`0.50/0.50`) yielded `0.70`–`0.90` top-10 overlap on `Data Analyst`, showing stable core foundations while surfacing cross-role skills when mobility is prioritized.

---

## 5. System Architecture & Product Implementation *(Member 02 Section)*

- **Backend REST API (`backend/app/main.py`):** 12-endpoint FastAPI/ASGI service (`/health`, `/occupations`, `/majors`, `/real-jobs`, `/careers/match`, `/skills`, `/occupations/{id}/skills`, `/skill-gap/analyze`, `/skill-gap/{id}`, `/recommendations/{student_id}`, `/recommendations/{student_id}/explanations`, `/openapi.json`) backed by a 17-table PostgreSQL-mirrored relational schema (`RelationalDatabaseManager`).
- **Interactive Web Application (`frontend/`):** Light-mode Next.js + TypeScript web explorer (`SkillGapDashboard.tsx`) with free-text major exploration, target-career skill checklist, Top-5 Best-Fit Careers matcher, Journey Story banner, real university course links, live Career Readiness Ring, `roadmap.sh`-style **Roadmap Tree View** (`Done ✓ / In Progress / To Learn`), **2-Career Pivot Comparison**, **Real Job Market Insights**, and the interactive animated Knowledge Graph canvas (`SkillGraphCanvas.tsx`).
- *(To be expanded by Member 02: Live PostgreSQL 17 deployment metrics & user usability testing results.)*

---

## 6. Limitations & Ethical Considerations

1. **Self-Reported Proficiency:** Student skill inputs are self-reported and explicitly labeled as such; unrecorded skills are never treated as proven incompetence.
2. **Absence of Empirical Learning Cost:** $C(s)$ is intentionally left `None` (`UNAVAILABLE_NO_EMPIRICAL_COST_DATA`) rather than fabricating study hours.
3. **Course Catalog Scope:** Specific external course links remain `UNAVAILABLE_NO_VERIFIED_COURSE_CATALOG` beyond the `13`-course pilot curriculum.

---

## 7. Conclusion

SkillGraph demonstrates that deterministic, dependency-aware NLP paired with a provenance-tracked Knowledge Graph and transparent linear scoring delivers high-precision skill extraction (`F1 = 0.9571`), statistically significant negation handling ($p < 0.0001$), and fully explainable career gap recommendations without paid AI APIs.
