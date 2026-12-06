"""SkillGraph Milestone 3: Explainable Skill Gap Analysis & Recommendation Engine.

Implements:
- ``PriorityWeights`` & ``BASELINE_WEIGHT_PRESETS``
- ``MultiOccupationAnalyzer`` (external career opportunity scoring O(s))
- ``PriorityScoringModel`` (transparent linear scoring P(s) = alpha*G(s) + beta*O(s) + gamma*D(s))
- ``LearningPathRecommender`` (honest heuristic or prerequisite-DAG learning path stages)
- ``SkillGapAnalysisEngine`` (student profile normalization, coverage metrics, 7-part explanations)
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import hashlib
import json
from typing import Any

import pandas as pd

from models.skill_extraction import SkillNormalizer
from scripts.build_graph import (
    PROFICIENCY_GAP_MAP,
    PROFICIENCY_TARGET_THRESHOLD,
    SkillGraphBuilder,
)


@dataclass(frozen=True)
class PriorityWeights:
    """Transparent weights for P(s) = alpha*G(s) + beta*O(s) + gamma*D(s) - delta*C(s)."""

    alpha: float = 0.7
    beta: float = 0.3
    gamma: float = 0.0
    delta: float = 0.0
    preset_name: str = "baseline_balanced_heuristic"


BASELINE_WEIGHT_PRESETS: dict[str, PriorityWeights] = {
    "baseline_balanced_heuristic": PriorityWeights(
        alpha=0.7, beta=0.3, gamma=0.0, delta=0.0, preset_name="baseline_balanced_heuristic"
    ),
    "target_gap_focused": PriorityWeights(
        alpha=0.85, beta=0.15, gamma=0.0, delta=0.0, preset_name="target_gap_focused"
    ),
    "cross_role_mobility": PriorityWeights(
        alpha=0.5, beta=0.5, gamma=0.0, delta=0.0, preset_name="cross_role_mobility"
    ),
    "curriculum_prerequisite_aware": PriorityWeights(
        alpha=0.6, beta=0.25, gamma=0.15, delta=0.0, preset_name="curriculum_prerequisite_aware"
    ),
}


def _proficiency_from_input(entry: dict[str, Any]) -> tuple[str, float, float]:
    """Maps a student skill entry to (proficiency_level, demonstrated_score, remaining_gap)."""
    raw_level = str(entry.get("proficiency_level") or "").strip().lower()
    raw_score = entry.get("proficiency_score")

    if raw_level in PROFICIENCY_GAP_MAP:
        demo, gap = PROFICIENCY_GAP_MAP[raw_level]
        return raw_level, demo, gap

    if raw_score is not None:
        score = max(0.0, min(1.0, float(raw_score)))
        if score >= PROFICIENCY_TARGET_THRESHOLD:
            return "proficient", score, 0.0
        if score >= 0.4:
            return "beginner", score, round(1.0 - score, 4)
        return "unrecorded", score, 1.0

    # Default when a skill is listed without explicit proficiency
    return "intermediate", 1.0, 0.0


class MultiOccupationAnalyzer:
    """Computes cross-occupation external opportunity O(s) across the SkillGraph."""

    def __init__(self, builder: SkillGraphBuilder) -> None:
        if not builder._built:
            builder.build()
        self.builder = builder
        self.df_demand = builder.edges["OCCUPATION_DEMANDS_SKILL"].copy()
        self.df_occs = builder.nodes["Occupation"].copy()
        self.occ_name_by_id = dict(zip(self.df_occs["occupation_id"], self.df_occs["occupation"]))
        self.total_occ_count = len(self.df_occs)

        # Pre-index demand rows by skill_id for O(1) lookup during analyze()
        self._by_skill: dict[str, list[tuple[str, int, int, float]]] = {}
        for row in self.df_demand.sort_values("demand_share", ascending=False).itertuples(index=False):
            self._by_skill.setdefault(row.skill_id, []).append((
                row.occupation_id,
                int(row.required_count),
                int(row.preferred_count),
                float(row.demand_share),
            ))

    def analyze_skill_opportunity(
        self,
        skill_id: str,
        target_occupation_id: str,
        candidate_occupation_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        """Returns external required/preferred occupation counts and normalized O(s) in [0, 1]."""
        rows = self._by_skill.get(skill_id, [])
        if candidate_occupation_ids:
            allowed = {oid for oid in candidate_occupation_ids if oid != target_occupation_id}
            filtered = [r for r in rows if r[0] in allowed]
            denom = max(1, len(allowed))
        else:
            filtered = [r for r in rows if r[0] != target_occupation_id]
            denom = max(1, self.total_occ_count - 1)

        req_rows = [r for r in filtered if r[1] > 0]
        pref_rows = [r for r in filtered if r[1] == 0 and r[2] > 0]

        weighted_hits = float(len(req_rows)) * 1.0 + float(len(pref_rows)) * 0.5
        o_score = min(1.0, round(weighted_hits / float(denom), 4))

        return {
            "O_external_opportunity": o_score,
            "external_required_count": len(req_rows),
            "external_preferred_count": len(pref_rows),
            "external_required_examples": [
                self.occ_name_by_id.get(r[0], r[0]) for r in req_rows[:4]
            ],
            "external_preferred_examples": [
                self.occ_name_by_id.get(r[0], r[0]) for r in pref_rows[:4]
            ],
            "total_external_occupations_evaluated": denom,
        }


class PriorityScoringModel:
    """Transparent, explainable linear priority scoring model P(s)."""

    def score_skill(
        self,
        demand_share: float,
        is_required: bool,
        remaining_gap: float,
        external_opportunity: float,
        weights: PriorityWeights,
        dependency_importance: float | None = None,
    ) -> dict[str, Any]:
        """Computes G(s), O(s), optional D(s), and P(s) with explicit status flags."""
        req_multiplier = 1.0 if is_required else 0.65
        g_score = min(1.0, round(float(demand_share) * req_multiplier * float(remaining_gap), 4))
        o_score = min(1.0, round(float(external_opportunity), 4))

        d_status = (
            "VERIFIED_CURRICULUM_PREREQUISITE_DAG"
            if dependency_importance is not None
            else "UNAVAILABLE_NO_VERIFIED_PREREQUISITE_GRAPH"
        )
        c_status = "UNAVAILABLE_NO_EMPIRICAL_COST_DATA"

        effective_gamma = float(weights.gamma) if dependency_importance is not None else 0.0
        denom = float(weights.alpha) + float(weights.beta) + effective_gamma
        if denom <= 0:
            denom = 1.0

        numerator = (
            float(weights.alpha) * g_score
            + float(weights.beta) * o_score
            + (effective_gamma * float(dependency_importance) if dependency_importance is not None else 0.0)
        )
        p_score = min(1.0, round(numerator / denom, 4))

        if p_score >= 0.45:
            tier = "Critical"
        elif p_score >= 0.25:
            tier = "High"
        elif p_score >= 0.12:
            tier = "Medium"
        else:
            tier = "Low"

        return {
            "priority_score": p_score,
            "priority_tier": tier,
            "formula": "P(s) = (alpha*G(s) + beta*O(s) + gamma*D(s)) / (alpha + beta + gamma)",
            "weights_applied": asdict(weights),
            "components": {
                "G_gap_importance": g_score,
                "O_external_opportunity": o_score,
                "D_dependency_importance": dependency_importance,
                "D_status": d_status,
                "C_learning_cost": None,
                "C_status": c_status,
            },
        }


class LearningPathRecommender:
    """Orders recommended gap skills into transparent learning stages."""

    def build_learning_path(
        self,
        recommendations: list[dict[str, Any]],
        verified_prerequisites: dict[str, list[str]] | None = None,
    ) -> dict[str, Any]:
        """Assigns learning stages and returns honest prerequisite/resource metadata."""
        has_prereqs = bool(verified_prerequisites)
        rec_ids = {r["skill_id"] for r in recommendations}

        stages_map: dict[str, list[dict[str, str]]] = {
            "Stage 1: Core Required Foundations": [],
            "Stage 2: High-Leverage Cross-Role Skills": [],
            "Stage 3: Role-Specific & Preferred Skills": [],
        }

        for rec in recommendations:
            sid = rec["skill_id"]
            if has_prereqs and verified_prerequisites:
                # Skills that are prerequisites for other recommended skills go to Stage 1
                is_prereq_for_other = any(
                    sid in verified_prerequisites.get(other_id, []) for other_id in rec_ids if other_id != sid
                )
                if is_prereq_for_other or rec["requirement_type"] == "required" and rec["priority_tier"] in {"Critical", "High"}:
                    stage = "Stage 1: Core Required Foundations"
                elif rec["requirement_type"] == "required" or rec["explanation"]["priority_calculation"]["components"]["O_external_opportunity"] >= 0.20:
                    stage = "Stage 2: High-Leverage Cross-Role Skills"
                else:
                    stage = "Stage 3: Role-Specific & Preferred Skills"
            else:
                if rec["requirement_type"] == "required" and rec["priority_tier"] in {"Critical", "High"}:
                    stage = "Stage 1: Core Required Foundations"
                elif rec["requirement_type"] == "required" or rec["explanation"]["priority_calculation"]["components"]["O_external_opportunity"] >= 0.20:
                    stage = "Stage 2: High-Leverage Cross-Role Skills"
                else:
                    stage = "Stage 3: Role-Specific & Preferred Skills"

            rec["learning_stage"] = stage
            stages_map[stage].append({
                "skill_id": rec["skill_id"],
                "canonical_skill": rec["canonical_skill"],
                "priority_tier": rec["priority_tier"],
            })

        return {
            "ordering_strategy": (
                "verified_prerequisite_dag_plus_priority"
                if has_prereqs
                else "heuristic_requirement_and_priority_tier_ordering"
            ),
            "prerequisite_graph_status": (
                "VERIFIED_CURRICULUM_PREREQUISITE_DAG"
                if has_prereqs
                else "UNAVAILABLE_NO_VERIFIED_PREREQUISITE_GRAPH"
            ),
            "learning_resources_status": "UNAVAILABLE_NO_VERIFIED_COURSE_CATALOG",
            "limitation_notice": (
                "Skill co-occurrence edges are statistical associations and are NOT treated as causal prerequisites. "
                "Specific course/resource links are omitted until a verified course catalog is ingested."
            ),
            "stages": [
                {"stage": name, "skills": items}
                for name, items in stages_map.items()
                if items
            ],
        }


class SkillGapAnalysisEngine:
    """End-to-end explainable skill gap analysis & recommendation orchestrator."""

    def __init__(
        self,
        builder: SkillGraphBuilder | None = None,
        verified_prerequisites: dict[str, list[str]] | None = None,
    ) -> None:
        self.builder = builder or SkillGraphBuilder(include_broad_country_mappings=False, min_co_occurrence=5)
        if not self.builder._built:
            self.builder.build()
        self.normalizer = SkillNormalizer(self.builder.df_taxonomy, include_broad_country_mappings=False)
        self.multi_occ = MultiOccupationAnalyzer(self.builder)
        self.scorer = PriorityScoringModel()
        self.path_recommender = LearningPathRecommender()
        self.verified_prerequisites = verified_prerequisites or {}

        self.df_occs = self.builder.nodes["Occupation"]
        self.df_demand = self.builder.edges["OCCUPATION_DEMANDS_SKILL"]
        self.df_co = self.builder.edges["CO_OCCURS_WITH"]
        self.skill_meta = self.builder.nodes["Skill"].set_index("skill_id").to_dict("index")

        # Pre-index co-occurring skills by skill_id for O(1) lookup
        self._co_by_skill: dict[str, list[dict[str, Any]]] = {}
        for row in self.df_co.sort_values("co_occurrence_count", ascending=False).itertuples(index=False):
            cnt = int(row.co_occurrence_count)
            self._co_by_skill.setdefault(row.source_skill_id, []).append({
                "skill_id": row.target_skill_id,
                "canonical_skill": row.target_skill,
                "co_occurrence_count": cnt,
                "relationship_tag": "statistical_co_occurrence_not_prerequisite",
            })
            self._co_by_skill.setdefault(row.target_skill_id, []).append({
                "skill_id": row.source_skill_id,
                "canonical_skill": row.source_skill,
                "co_occurrence_count": cnt,
                "relationship_tag": "statistical_co_occurrence_not_prerequisite",
            })

    def _resolve_occupation(self, target_occupation: str) -> dict[str, Any]:
        needle = target_occupation.strip().lower()
        match = self.df_occs[
            (self.df_occs["occupation_id"].str.lower() == needle)
            | (self.df_occs["occupation"].str.lower() == needle)
        ]
        if match.empty:
            raise KeyError(f"Unknown target occupation: '{target_occupation}'")
        return match.iloc[0].to_dict()

    def _normalize_student_profile(
        self,
        profile: dict[str, Any],
        strict_validation: bool = False,
    ) -> tuple[dict[str, dict[str, Any]], list[str], list[dict[str, Any]]]:
        """Normalizes supplied student skills against the 230-skill taxonomy."""
        known_map: dict[str, dict[str, Any]] = {}
        unknown_skills: list[str] = []
        normalized_records: list[dict[str, Any]] = []

        for raw_entry in profile.get("skills", []):
            mention = str(raw_entry.get("skill", "")).strip()
            if not mention:
                continue
            norm = self.normalizer.normalize(mention)
            if norm["skill_id"] is None:
                unknown_skills.append(mention)
                continue

            level, demo_score, rem_gap = _proficiency_from_input(raw_entry)
            sid = norm["skill_id"]
            rec = {
                "skill_id": sid,
                "canonical_skill": norm["canonical_skill"],
                "proficiency_level": level,
                "proficiency_score": demo_score,
                "remaining_gap": rem_gap,
                "evidence_source": str(raw_entry.get("evidence_source") or "self_reported_profile"),
            }
            normalized_records.append(rec)
            # Keep strongest demonstrated proficiency if duplicated
            if sid not in known_map or demo_score > known_map[sid]["proficiency_score"]:
                known_map[sid] = rec

        if strict_validation and unknown_skills:
            raise ValueError(f"Unrecognized skills in strict mode: {', '.join(unknown_skills)}")

        return known_map, unknown_skills, normalized_records

    def _co_occurring_skills(self, skill_id: str, limit: int = 5) -> list[dict[str, Any]]:
        return self._co_by_skill.get(skill_id, [])[:limit]

    def analyze(
        self,
        profile: dict[str, Any],
        target_occupation: str,
        candidate_occupations: list[str] | None = None,
        exclude_skill_types: list[str] | None = None,
        top_k: int = 10,
        strict_validation: bool = False,
        weights: PriorityWeights | None = None,
        run_sensitivity: bool = False,
    ) -> dict[str, Any]:
        """Runs full explainable skill gap analysis and returns persisted-ready payload."""
        occ = self._resolve_occupation(target_occupation)
        occ_id = occ["occupation_id"]
        known_map, unknown_skills, _ = self._normalize_student_profile(
            profile, strict_validation=strict_validation
        )
        applied_weights = weights or BASELINE_WEIGHT_PRESETS["baseline_balanced_heuristic"]

        cand_ids: list[str] | None = None
        if candidate_occupations:
            cand_ids = []
            for c in candidate_occupations:
                try:
                    cand_ids.append(self._resolve_occupation(c)["occupation_id"])
                except KeyError:
                    continue

        excluded_types = {t.strip().lower() for t in (exclude_skill_types or []) if t.strip()}

        occ_demands = self.df_demand[self.df_demand["occupation_id"] == occ_id].copy()
        total_postings = int(occ_demands["occupation_total_postings"].max()) if not occ_demands.empty else 0

        possessed_count = 0
        partial_count = 0
        missing_req_count = 0
        missing_pref_count = 0
        req_total = 0
        req_covered_sum = 0.0
        weighted_demand_sum = 0.0
        weighted_covered_sum = 0.0

        gap_candidates: list[dict[str, Any]] = []

        for row in occ_demands.itertuples(index=False):
            sid = row.skill_id
            meta = self.skill_meta.get(sid, {})
            skill_type = str(meta.get("skill_type", "Unknown"))
            skill_cat = str(meta.get("skill_category", "Unknown"))
            is_required = int(row.required_count) > 0
            req_type = "required" if is_required else "preferred"

            known = known_map.get(sid)
            demo_score = float(known["proficiency_score"]) if known else 0.0
            rem_gap = float(known["remaining_gap"]) if known else 1.0

            if known is None:
                profile_status = "unrecorded"
            elif rem_gap == 0.0:
                profile_status = "possessed"
            else:
                profile_status = "partially_demonstrated"

            if profile_status == "possessed":
                possessed_count += 1
            elif profile_status == "partially_demonstrated":
                partial_count += 1
            elif is_required:
                missing_req_count += 1
            else:
                missing_pref_count += 1

            if is_required:
                req_total += 1
                req_covered_sum += demo_score

            weight_demand = float(row.demand_share) * (1.0 if is_required else 0.5)
            weighted_demand_sum += weight_demand
            weighted_covered_sum += weight_demand * demo_score

            if rem_gap <= 0.0:
                continue
            if skill_type.lower() in excluded_types:
                continue

            opp = self.multi_occ.analyze_skill_opportunity(sid, occ_id, candidate_occupation_ids=cand_ids)
            dep_val: float | None = None
            if self.verified_prerequisites:
                # Fraction of recommended/demanded skills that depend on sid
                dependents = sum(1 for deps in self.verified_prerequisites.values() if sid in deps)
                dep_val = min(1.0, round(dependents / max(1, len(self.verified_prerequisites)), 4))

            scoring = self.scorer.score_skill(
                demand_share=float(row.demand_share),
                is_required=is_required,
                remaining_gap=rem_gap,
                external_opportunity=opp["O_external_opportunity"],
                weights=applied_weights,
                dependency_importance=dep_val,
            )

            co_skills = self._co_occurring_skills(sid, limit=5)
            student_status_text = (
                f"Skill '{row.canonical_skill}' is not recorded in the supplied student profile "
                "(absence of record does not prove lack of competence)."
                if known is None
                else f"Skill '{row.canonical_skill}' is recorded as '{known['proficiency_level']}' "
                f"(demonstrated={demo_score:.2f}, remaining_gap={rem_gap:.2f})."
            )

            explanation = {
                "skill": row.canonical_skill,
                "skill_id": sid,
                "why_identified": (
                    f"Demanded in {int(row.job_count)}/{int(row.occupation_total_postings)} "
                    f"({float(row.demand_share) * 100:.1f}%) postings for {occ['occupation']} as {req_type}."
                ),
                "occupation_requirement_role": (
                    f"{req_type.capitalize()} skill in {occ['occupation']} "
                    f"(required_postings={int(row.required_count)}, preferred_postings={int(row.preferred_count)})."
                ),
                "student_profile_status": student_status_text,
                "importance_assessment": (
                    f"Gap importance G(s)={scoring['components']['G_gap_importance']:.4f} "
                    f"with priority tier '{scoring['priority_tier']}'."
                ),
                "multi_occupation_relevance": (
                    f"External opportunity O(s)={opp['O_external_opportunity']:.4f}: required in "
                    f"{opp['external_required_count']} and preferred in {opp['external_preferred_count']} "
                    f"other occupation(s)"
                    + (
                        f" (e.g., {', '.join(opp['external_required_examples'][:3])})."
                        if opp["external_required_examples"]
                        else "."
                    )
                ),
                "priority_calculation": {
                    "priority_score": scoring["priority_score"],
                    "formula": scoring["formula"],
                    "weights": scoring["weights_applied"],
                    "components": scoring["components"],
                },
                "supporting_evidence": {
                    "job_postings_demanding": int(row.job_count),
                    "occupation_total_postings": int(row.occupation_total_postings),
                    "demand_share": round(float(row.demand_share), 4),
                    "external_required_occupations": opp["external_required_examples"],
                    "external_preferred_occupations": opp["external_preferred_examples"],
                    "co_occurring_skills": co_skills,
                    "dataset_provenance": "global_jobs_cleaned.csv (synthetic benchmark)",
                },
            }

            gap_candidates.append({
                "rank": 0,
                "skill_id": sid,
                "canonical_skill": row.canonical_skill,
                "skill_category": skill_cat,
                "skill_type": skill_type,
                "requirement_type": req_type,
                "profile_status": profile_status,
                "priority_score": scoring["priority_score"],
                "priority_tier": scoring["priority_tier"],
                "learning_stage": "",
                "scoring": scoring,
                "explanation": explanation,
            })

        gap_candidates.sort(
            key=lambda x: (-x["priority_score"], 0 if x["requirement_type"] == "required" else 1, x["skill_id"])
        )
        top_recs = gap_candidates[: max(1, int(top_k))]
        for idx, rec in enumerate(top_recs, start=1):
            rec["rank"] = idx

        learning_path = self.path_recommender.build_learning_path(
            top_recs, verified_prerequisites=self.verified_prerequisites
        )

        req_cov = round(req_covered_sum / max(1, req_total), 4)
        overall_cov = round(weighted_covered_sum / max(1e-9, weighted_demand_sum), 4)
        gap_score = round(max(0.0, 1.0 - overall_cov), 4)

        student_id = str(profile.get("student_id") or "SYNTHETIC_STUDENT").strip()
        created_at = datetime.now(timezone.utc).isoformat()
        digest = hashlib.sha1(
            f"{student_id}|{occ_id}|{created_at}|{json.dumps(applied_weights.__dict__)}".encode("utf-8")
        ).hexdigest()[:12].upper()

        sensitivity_summary: dict[str, Any] | None = None
        if run_sensitivity and gap_candidates:
            baseline_top = [r["skill_id"] for r in top_recs]
            preset_comparisons: dict[str, Any] = {}
            for pname, pweights in BASELINE_WEIGHT_PRESETS.items():
                if pname == applied_weights.preset_name:
                    continue
                rescored = []
                for item in gap_candidates:
                    comps = item["scoring"]["components"]
                    res = self.scorer.score_skill(
                        demand_share=item["explanation"]["supporting_evidence"]["demand_share"],
                        is_required=(item["requirement_type"] == "required"),
                        remaining_gap=1.0 if item["profile_status"] == "unrecorded" else 0.5,
                        external_opportunity=comps["O_external_opportunity"],
                        weights=pweights,
                        dependency_importance=comps["D_dependency_importance"],
                    )
                    rescored.append((res["priority_score"], item["skill_id"]))
                rescored.sort(key=lambda t: (-t[0], t[1]))
                alt_top = [sid for _, sid in rescored[: len(baseline_top)]]
                overlap = len(set(baseline_top) & set(alt_top)) / max(1, len(baseline_top))
                preset_comparisons[pname] = {
                    "top_k_overlap": round(overlap, 4),
                    "top_skills": alt_top,
                }
            sensitivity_summary = {
                "baseline_preset": applied_weights.preset_name,
                "preset_comparisons": preset_comparisons,
            }

        return {
            "analysis_id": f"GAP-{digest}",
            "student_id": student_id,
            "is_synthetic_profile": bool(profile.get("is_synthetic", True)),
            "created_at": created_at,
            "target_occupation": {
                "occupation_id": occ_id,
                "occupation": occ["occupation"],
                "industry": occ["industry"],
                "total_postings_analyzed": total_postings,
            },
            "coverage_metrics": {
                "required_skill_coverage": req_cov,
                "overall_weighted_coverage": overall_cov,
                "skill_gap_score": gap_score,
                "possessed_count": possessed_count,
                "partially_demonstrated_count": partial_count,
                "missing_required_count": missing_req_count,
                "missing_preferred_count": missing_pref_count,
                "target_total_demanded_skills": int(len(occ_demands)),
            },
            "unrecognized_input_skills": unknown_skills,
            "priority_recommendations": top_recs,
            "learning_path": learning_path,
            "sensitivity_analysis": sensitivity_summary,
        }
