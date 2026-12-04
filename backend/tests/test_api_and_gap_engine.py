"""Unit and Integration Tests for SkillGraph Milestone 3 Engine & REST API."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.main import (  # noqa: E402
    SkillGraphASGIApp,
    SkillGraphTestClient,
    create_app,
)


class TestSkillGraphM3Backend(unittest.TestCase):
    """Tests all 9 API endpoints, Pydantic v2 validation, and 7-part explanations."""

    @classmethod
    def setUpClass(cls) -> None:
        app = create_app(db_path=":memory:")
        assert isinstance(app, SkillGraphASGIApp)
        cls.client = SkillGraphTestClient(app)

    def test_health_and_openapi(self) -> None:
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "ok")
        self.assertGreater(data["graph_nodes"], 2000)
        self.assertGreater(data["graph_edges"], 30000)
        self.assertEqual(data["table_counts"]["skills"], 230)
        self.assertEqual(data["table_counts"]["occupations"], 53)

        spec_res = self.client.get("/openapi.json")
        self.assertEqual(spec_res.status_code, 200)
        spec = spec_res.json()
        self.assertEqual(spec["openapi"], "3.1.0")
        self.assertGreaterEqual(len(spec["paths"]), 8)
        self.assertEqual(len(spec["components"]["schemas"]), 13)

    def test_occupations_and_skills_queries(self) -> None:
        occ_res = self.client.get("/occupations?search=Data")
        self.assertEqual(occ_res.status_code, 200)
        occs = occ_res.json()
        self.assertTrue(any(o["occupation"] == "Data Analyst" for o in occs))

        majors_res = self.client.get("/majors")
        self.assertEqual(majors_res.status_code, 200)
        self.assertGreaterEqual(len(majors_res.json()), 1)

        real_res = self.client.get("/real-jobs?occupation=Software%20Developer")
        self.assertEqual(real_res.status_code, 200)
        self.assertGreaterEqual(len(real_res.json()), 1)

        match_res = self.client.post("/careers/match", json={"skills": ["Python", "SQL"], "top_n": 5})
        self.assertEqual(match_res.status_code, 200)
        self.assertEqual(len(match_res.json()), 5)

        skill_res = self.client.get("/skills?search=SQL")
        self.assertEqual(skill_res.status_code, 200)
        skills = skill_res.json()
        self.assertTrue(any(s["canonical_skill"] == "SQL" for s in skills))

        occ_skills = self.client.get("/occupations/SG-OC-002/skills")
        self.assertEqual(occ_skills.status_code, 200)
        self.assertGreater(occ_skills.json()["total_skills"], 0)

        missing_occ = self.client.get("/occupations/UNKNOWN_OCC/skills")
        self.assertEqual(missing_occ.status_code, 404)

    def test_analyze_persistence_and_explanations(self) -> None:
        payload = {
            "student_id": "SYNTHETIC_TEST_01",
            "target_occupation": "Data Analyst",
            "skills": [
                {"skill": "Python", "proficiency_level": "intermediate"},
                {"skill": "SQL", "proficiency_level": "beginner"},
            ],
            "exclude_skill_types": ["Language"],
            "top_k": 5,
            "run_sensitivity": True,
        }
        res = self.client.post("/skill-gap/analyze", json=payload)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        analysis_id = body["analysis_id"]
        self.assertTrue(analysis_id.startswith("GAP-"))
        self.assertEqual(body["target_occupation"]["occupation"], "Data Analyst")
        self.assertGreater(len(body["priority_recommendations"]), 0)
        self.assertIsNotNone(body["sensitivity_analysis"])

        for rec in body["priority_recommendations"]:
            self.assertNotEqual(rec["skill_type"].lower(), "language")
            exp = rec["explanation"]
            for key in (
                "why_identified",
                "occupation_requirement_role",
                "student_profile_status",
                "importance_assessment",
                "multi_occupation_relevance",
                "priority_calculation",
                "supporting_evidence",
            ):
                self.assertIn(key, exp)
            comps = exp["priority_calculation"]["components"]
            self.assertIn(
                comps["D_status"],
                {"UNAVAILABLE_NO_VERIFIED_PREREQUISITE_GRAPH", "VERIFIED_CURRICULUM_PREREQUISITE_DAG"},
            )
            self.assertEqual(comps["C_status"], "UNAVAILABLE_NO_EMPIRICAL_COST_DATA")

        # Persisted lookup by analysis_id
        get_res = self.client.get(f"/skill-gap/{analysis_id}")
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.json()["analysis_id"], analysis_id)

        # Latest recommendations & explanations by student_id
        rec_res = self.client.get("/recommendations/SYNTHETIC_TEST_01")
        self.assertEqual(rec_res.status_code, 200)
        self.assertEqual(rec_res.json()["learning_resources_status"], "UNAVAILABLE_NO_VERIFIED_COURSE_CATALOG")

        exp_res = self.client.get("/recommendations/SYNTHETIC_TEST_01/explanations")
        self.assertEqual(exp_res.status_code, 200)
        self.assertEqual(len(exp_res.json()["explanations"]), len(body["priority_recommendations"]))

    def test_error_contracts(self) -> None:
        # 404 unknown occupation
        res_404 = self.client.post(
            "/skill-gap/analyze",
            json={"student_id": "S1", "target_occupation": "Astral Wizard", "skills": []},
        )
        self.assertEqual(res_404.status_code, 404)
        self.assertEqual(res_404.json()["error_code"], "RESOURCE_NOT_FOUND")

        # 400 strict unknown skill
        res_400 = self.client.post(
            "/skill-gap/analyze",
            json={
                "student_id": "S1",
                "target_occupation": "Data Analyst",
                "skills": [{"skill": "NonExistentSkillXYZ"}],
                "strict_validation": True,
            },
        )
        self.assertEqual(res_400.status_code, 400)
        self.assertEqual(res_400.json()["error_code"], "INVALID_INPUT")

        # 422 invalid weights (sum == 0)
        res_422 = self.client.post(
            "/skill-gap/analyze",
            json={
                "student_id": "S1",
                "target_occupation": "Data Analyst",
                "skills": [],
                "weights": {"alpha": 0.0, "beta": 0.0, "gamma": 0.0, "delta": 0.0},
            },
        )
        self.assertEqual(res_422.status_code, 422)

        # 404 missing analysis & student
        self.assertEqual(self.client.get("/skill-gap/GAP-MISSING").status_code, 404)
        self.assertEqual(self.client.get("/recommendations/UNKNOWN_STUDENT").status_code, 404)
        self.assertEqual(self.client.get("/recommendations/UNKNOWN_STUDENT/explanations").status_code, 404)


if __name__ == "__main__":
    unittest.main()
