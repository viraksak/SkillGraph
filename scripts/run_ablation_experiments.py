"""SkillGraph Milestone 3: Priority Weight, Curriculum Prerequisite & Domain-Filter Ablation Runner.

Evaluates:
1. Weight-preset sensitivity (`baseline_balanced_heuristic` vs `target_gap_focused` vs `cross_role_mobility`)
2. Curriculum prerequisite ablation (`gamma=0.0` vs `gamma=0.15` using verified `PREREQUISITE_OF` edges)
3. Domain-vs-language skill filtering (`exclude_skill_types=[]` vs `["Language"]`)

Saves structured JSON output to `outputs/reports/ablation_summary.json`.
"""

from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path
import sys
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from models.recommendation import (  # noqa: E402
    BASELINE_WEIGHT_PRESETS,
    SkillGapAnalysisEngine,
)
from scripts.build_graph import SkillGraphBuilder  # noqa: E402
from scripts.ingest_curriculum import CurriculumIngestionPipeline  # noqa: E402

TARGET_OCCUPATIONS = [
    "Data Analyst",
    "Business Intelligence Analyst",
    "Data Scientist",
    "Data Engineer",
    "Machine Learning Engineer",
]

SAMPLE_STUDENT_PROFILE: dict[str, Any] = {
    "student_id": "SYNTHETIC_ABLATION_BENCHMARK",
    "is_synthetic": True,
    "skills": [
        {"skill": "Python", "proficiency_level": "intermediate"},
        {"skill": "SQL", "proficiency_level": "beginner"},
        {"skill": "Communication", "proficiency_level": "advanced"},
    ],
}


def _build_prereq_map(verified_edges: list[dict[str, Any]]) -> dict[str, list[str]]:
    prereq_map: dict[str, list[str]] = defaultdict(list)
    for edge in verified_edges:
        target = edge.get("target_skill_id") or edge.get("to_skill_id") or edge.get("skill_id")
        prereq = edge.get("source_skill_id") or edge.get("from_skill_id") or edge.get("prerequisite_skill_id")
        if target and prereq and prereq not in prereq_map[target]:
            prereq_map[target].append(prereq)
    return dict(prereq_map)


def run_ablations() -> dict[str, Any]:
    builder = SkillGraphBuilder(include_broad_country_mappings=False, min_co_occurrence=5)
    builder.build()

    majors_csv = ROOT_DIR / "data" / "raw" / "real_university_majors.csv"
    courses_csv = ROOT_DIR / "data" / "raw" / "real_university_courses.csv"
    curriculum_pipeline = CurriculumIngestionPipeline(builder.taxonomy_path)
    majors = curriculum_pipeline.load_records(majors_csv)
    courses = curriculum_pipeline.load_records(courses_csv)
    ingested = curriculum_pipeline.ingest(majors, courses)
    prereq_map = ingested["verified_skill_prerequisites"]

    engine_no_prereq = SkillGapAnalysisEngine(builder=builder, verified_prerequisites=None)
    engine_with_prereq = SkillGapAnalysisEngine(builder=builder, verified_prerequisites=prereq_map)

    per_occupation: list[dict[str, Any]] = []
    for occ in TARGET_OCCUPATIONS:
        base = engine_no_prereq.analyze(
            profile=SAMPLE_STUDENT_PROFILE,
            target_occupation=occ,
            exclude_skill_types=["Language"],
            top_k=10,
            weights=BASELINE_WEIGHT_PRESETS["baseline_balanced_heuristic"],
            run_sensitivity=True,
        )
        unfiltered = engine_no_prereq.analyze(
            profile=SAMPLE_STUDENT_PROFILE,
            target_occupation=occ,
            exclude_skill_types=[],
            top_k=10,
            weights=BASELINE_WEIGHT_PRESETS["baseline_balanced_heuristic"],
        )
        with_prereq = engine_with_prereq.analyze(
            profile=SAMPLE_STUDENT_PROFILE,
            target_occupation=occ,
            exclude_skill_types=["Language"],
            top_k=10,
            weights=BASELINE_WEIGHT_PRESETS["curriculum_prerequisite_aware"],
        )

        base_top = [r["skill_id"] for r in base["priority_recommendations"]]
        unfiltered_top = [r["skill_id"] for r in unfiltered["priority_recommendations"]]
        prereq_top = [r["skill_id"] for r in with_prereq["priority_recommendations"]]

        per_occupation.append({
            "occupation": occ,
            "baseline_top_skills": [r["canonical_skill"] for r in base["priority_recommendations"][:5]],
            "language_filter_removed_count": len(set(unfiltered_top) - set(base_top)),
            "prerequisite_top10_overlap": round(
                len(set(base_top) & set(prereq_top)) / max(1, len(base_top)), 4
            ),
            "prerequisite_graph_status": with_prereq["learning_path"]["prerequisite_graph_status"],
            "weight_preset_sensitivity": base["sensitivity_analysis"],
        })

    summary = {
        "experiment": "Milestone 3 Priority, Prerequisite & Domain-Filter Ablations",
        "curriculum_stats": {
            "majors_validated": ingested["majors_validated"],
            "courses_validated": ingested["courses_validated"],
            "course_skills_extracted": ingested["course_skills_extracted"],
            "verified_prerequisite_edges": sum(len(v) for v in prereq_map.values()),
        },
        "occupations_evaluated": len(per_occupation),
        "per_occupation_results": per_occupation,
    }

    out_path = ROOT_DIR / "outputs" / "reports" / "ablation_summary.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    res = run_ablations()
    print(json.dumps({
        "occupations_evaluated": res["occupations_evaluated"],
        "curriculum_stats": res["curriculum_stats"],
        "output": "outputs/reports/ablation_summary.json",
    }, indent=2))
