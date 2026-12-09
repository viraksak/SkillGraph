"""SkillGraph REST API Service (Milestone 3).

Provides 9 documented endpoints (including `/openapi.json`) with Pydantic v2
validation, CORS support for the Next.js frontend, and relational persistence via
``RelationalDatabaseManager`` + ``SkillGapAnalysisEngine``.

Runtime Modes:
- If ``fastapi`` is installed, ``create_app()`` builds a native ``fastapi.FastAPI`` app.
- Otherwise, ``create_app()`` returns ``SkillGraphASGIApp``, a pure-Python ASGI 3.0
  application with Pydantic v2 validation and OpenAPI 3.1.0 schema generation, plus
  ``SkillGraphTestClient`` for deterministic in-process testing.
"""

from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import threading
from typing import Any, Callable
from urllib.parse import parse_qs

from pydantic import BaseModel, Field, model_validator

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from models.recommendation import (  # noqa: E402
    PriorityWeights,
    SkillGapAnalysisEngine,
)
from scripts.build_graph import (  # noqa: E402
    RelationalDatabaseManager,
    SkillGraphBuilder,
    inspect_postgresql_environment,
)
from scripts.ingest_curriculum import CurriculumIngestionPipeline  # noqa: E402

API_TITLE = "SkillGraph Career Skill Gap & Recommendation API"
API_VERSION = "0.3.0-m3"
FASTAPI_INSTALLED = importlib.util.find_spec("fastapi") is not None


# ---------------------------------------------------------------------------
# 13 Pydantic v2 Component Schemas
# ---------------------------------------------------------------------------


class ErrorResponse(BaseModel):
    error_code: str
    detail: str
    status_code: int


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    api_framework_mode: str
    fastapi_installed: bool
    graph_nodes: int
    graph_edges: int
    database_backend_active: str
    postgresql_env: dict[str, Any]
    table_counts: dict[str, int]


class OccupationSummary(BaseModel):
    occupation_id: str
    occupation: str
    industry_id: str | None = None
    industry: str
    department_label: str | None = None
    isco08_code_candidate: str | None = None
    isco08_label_candidate: str | None = None
    posting_count: int


class SkillSummary(BaseModel):
    skill_id: str
    canonical_skill: str
    skill_category: str
    skill_type: str
    taxonomy_source: str
    mapping_status: str


class OccupationSkillsResponse(BaseModel):
    occupation_id: str
    occupation: str
    industry: str
    isco08_code_candidate: str | None = None
    isco08_label_candidate: str | None = None
    total_skills: int
    required_skills: list[dict[str, Any]]
    preferred_only_skills: list[dict[str, Any]]
    all_skills: list[dict[str, Any]]


class StudentSkillInput(BaseModel):
    skill: str = Field(..., min_length=1)
    proficiency_level: str | None = None
    proficiency_score: float | None = Field(default=None, ge=0.0, le=1.0)
    evidence_source: str | None = "self_reported_profile"


class PriorityWeightsInput(BaseModel):
    alpha: float = Field(default=0.7, ge=0.0)
    beta: float = Field(default=0.3, ge=0.0)
    gamma: float = Field(default=0.0, ge=0.0)
    delta: float = Field(default=0.0, ge=0.0)
    preset_name: str = "baseline_balanced_heuristic"

    @model_validator(mode="after")
    def validate_positive_sum(self) -> "PriorityWeightsInput":
        if (self.alpha + self.beta + self.gamma) <= 0.0:
            raise ValueError("alpha + beta + gamma must be greater than 0.")
        return self


class SkillGapAnalyzeRequest(BaseModel):
    student_id: str = Field(..., min_length=1)
    target_occupation: str = Field(..., min_length=1)
    skills: list[StudentSkillInput] = Field(default_factory=list)
    candidate_occupations: list[str] = Field(default_factory=list)
    exclude_skill_types: list[str] = Field(default_factory=list)
    is_synthetic: bool = True
    strict_validation: bool = False
    top_k: int = Field(default=10, ge=1, le=230)
    weights: PriorityWeightsInput | None = None
    run_sensitivity: bool = False


class StructuredExplanationModel(BaseModel):
    skill: str
    skill_id: str
    why_identified: str
    occupation_requirement_role: str
    student_profile_status: str
    importance_assessment: str
    multi_occupation_relevance: str
    priority_calculation: dict[str, Any]
    supporting_evidence: dict[str, Any]


class SkillRecommendationItem(BaseModel):
    rank: int
    skill_id: str
    canonical_skill: str
    skill_category: str
    skill_type: str
    requirement_type: str
    profile_status: str
    priority_score: float
    priority_tier: str
    learning_stage: str
    scoring: dict[str, Any]
    explanation: StructuredExplanationModel


class SkillGapAnalysisResponse(BaseModel):
    analysis_id: str
    student_id: str
    is_synthetic_profile: bool
    created_at: str
    target_occupation: dict[str, Any]
    coverage_metrics: dict[str, Any]
    unrecognized_input_skills: list[str]
    priority_recommendations: list[SkillRecommendationItem]
    learning_path: dict[str, Any]
    sensitivity_analysis: dict[str, Any] | None = None


class StudentRecommendationsResponse(BaseModel):
    analysis_id: str
    student_id: str
    target_occupation: dict[str, Any]
    recommendations: list[SkillRecommendationItem]
    learning_path: dict[str, Any]
    ordering_strategy: str
    learning_resources_status: str
    limitation_notice: str


class StudentExplanationsResponse(BaseModel):
    analysis_id: str
    student_id: str
    target_occupation: dict[str, Any]
    explanations: list[StructuredExplanationModel]


COMPONENT_SCHEMAS: list[type[BaseModel]] = [
    HealthResponse,
    OccupationSummary,
    SkillSummary,
    OccupationSkillsResponse,
    StudentSkillInput,
    PriorityWeightsInput,
    SkillGapAnalyzeRequest,
    SkillRecommendationItem,
    StructuredExplanationModel,
    SkillGapAnalysisResponse,
    StudentRecommendationsResponse,
    StudentExplanationsResponse,
    ErrorResponse,
]


# ---------------------------------------------------------------------------
# Service Container & Core Handlers
# ---------------------------------------------------------------------------


class APIHTTPError(Exception):
    def __init__(self, status_code: int, error_code: str, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.error_code = error_code
        self.detail = detail

    def to_dict(self) -> dict[str, Any]:
        return ErrorResponse(
            error_code=self.error_code,
            detail=self.detail,
            status_code=self.status_code,
        ).model_dump()


class SkillGraphService:
    """Shared domain service backing both FastAPI and SkillGraphASGIApp."""

    def __init__(self, db_path: str = ":memory:") -> None:
        self.builder = SkillGraphBuilder(include_broad_country_mappings=False, min_co_occurrence=5)
        self.builder.build()
        self.db = RelationalDatabaseManager(builder=self.builder, db_path=db_path)
        verified_prereqs: dict[str, list[str]] | None = None
        majors_csv = ROOT_DIR / "data" / "raw" / "real_university_majors.csv"
        courses_csv = ROOT_DIR / "data" / "raw" / "real_university_courses.csv"
        if majors_csv.exists() and courses_csv.exists():
            try:
                cp = CurriculumIngestionPipeline(self.builder.taxonomy_path)
                majors = cp.load_records(majors_csv)
                courses = cp.load_records(courses_csv)
                ingested = cp.ingest(majors, courses, db_manager=self.db)
                verified_prereqs = ingested.get("verified_skill_prerequisites")
            except Exception:
                verified_prereqs = None
        self.engine = SkillGapAnalysisEngine(
            builder=self.builder, verified_prerequisites=verified_prereqs
        )
        self.graph_summary = self.builder.summary()
        self._pg_env_cache = inspect_postgresql_environment()
        self._db_lock = threading.Lock()
        self._real_jobs_cache: list[dict[str, Any]] | None = None
        self._real_jobs_lock = threading.Lock()
        self._occ_req_skills: dict[str, set[str]] = {}
        df_demand = self.builder.edges["OCCUPATION_DEMANDS_SKILL"]
        for occ in self.list_occupations():
            oid = occ["occupation_id"]
            sub = df_demand[df_demand["occupation_id"] == oid]
            if not sub.empty:
                req = sub[sub["required_count"] > 0]
                target_df = req if not req.empty else sub
                self._occ_req_skills[oid] = set(target_df["skill_id"].tolist())

    def list_real_jobs(self, occupation: str | None = None) -> list[dict[str, Any]]:
        """Loads real public job postings from data/raw/real_job_postings.csv with extracted skills."""
        if self._real_jobs_cache is None:
            with self._real_jobs_lock:
                if self._real_jobs_cache is None:
                    import pandas as pd

                    real_csv = ROOT_DIR / "data" / "raw" / "real_job_postings.csv"
                    if not real_csv.exists():
                        self._real_jobs_cache = []
                    else:
                        from models.skill_extraction import DictionarySkillExtractor

                        fast_ext = DictionarySkillExtractor(
                            self.builder.df_taxonomy,
                            include_broad_country_mappings=False,
                        )
                        df_real = pd.read_csv(real_csv)
                        records: list[dict[str, Any]] = []
                        for row in df_real.to_dict(orient="records"):
                            text = str(row.get("description") or "")
                            extracted = sorted({
                                m["canonical_skill"]
                                for m in fast_ext.extract(text)
                                if not m.get("is_negated")
                            })
                            records.append({
                                "job_id": str(row.get("job_id") or ""),
                                "occupation": str(row.get("occupation") or ""),
                                "job_title": str(row.get("job_title") or ""),
                                "company_name": str(row.get("company_name") or ""),
                                "location": str(row.get("location") or ""),
                                "country": str(row.get("country") or ""),
                                "seniority_level": str(row.get("seniority_level") or ""),
                                "source_name": str(row.get("source_name") or ""),
                                "source_url": str(row.get("source_url") or ""),
                                "extracted_skills": extracted,
                            })
                        self._real_jobs_cache = records

        if not occupation:
            return self._real_jobs_cache
        needle = occupation.strip().lower()
        return [
            r
            for r in self._real_jobs_cache
            if needle in r["occupation"].lower() or needle in r["job_title"].lower()
        ]

    def get_health(self, mode: str) -> dict[str, Any]:
        with self._db_lock:
            table_counts = self.db.list_tables_and_counts()
        return HealthResponse(
            status="ok",
            service=API_TITLE,
            version=API_VERSION,
            api_framework_mode=mode,
            fastapi_installed=FASTAPI_INSTALLED,
            graph_nodes=int(self.graph_summary["total_active_nodes"]),
            graph_edges=int(self.graph_summary["total_active_edges"]),
            database_backend_active=f"sqlite3({self.db.db_path}) [PostgreSQL DDL & constraints mirrored]",
            postgresql_env=self._pg_env_cache,
            table_counts=table_counts,
        ).model_dump()

    def list_occupations(
        self, industry: str | None = None, search: str | None = None
    ) -> list[dict[str, Any]]:
        rows = self.db.fetch_occupations(industry=industry, search=search)
        return [OccupationSummary(**r).model_dump() for r in rows]

    def list_majors(self) -> list[dict[str, Any]]:
        majors = self.db.fetch_majors()
        out: list[dict[str, Any]] = []
        for m in majors:
            mid = m["major_id"]
            courses = self.db.fetch_courses(major_id=mid)
            skill_rows = self.db.conn.execute(
                """SELECT DISTINCT s.canonical_skill, c.course_code, c.course_title
                   FROM course_skills cs
                   JOIN university_courses c ON c.course_id = cs.course_id
                   JOIN skills s ON s.skill_id = cs.skill_id
                   WHERE c.major_id = ?
                   ORDER BY s.canonical_skill ASC, c.course_code ASC""",
                (mid,),
            ).fetchall()
            skill_courses: dict[str, list[dict[str, str]]] = {}
            for r in skill_rows:
                skill_courses.setdefault(r["canonical_skill"], []).append({
                    "course_code": r["course_code"],
                    "course_title": r["course_title"],
                })
            out.append({
                **m,
                "courses": courses,
                "skills": sorted(skill_courses.keys()),
                "skill_courses": skill_courses,
            })
        return out

    def match_best_careers(self, skills: list[str], top_n: int = 5) -> list[dict[str, Any]]:
        """Ranks all occupations by coverage against a supplied list of skill names."""
        known_norm, _, _ = self.engine._normalize_student_profile(
            {"skills": [{"skill": s, "proficiency_level": "intermediate"} for s in skills]},
            strict_validation=False,
        )
        known_ids = set(known_norm.keys())
        ranked: list[dict[str, Any]] = []
        for occ in self.list_occupations():
            oid = occ["occupation_id"]
            req_set = self._occ_req_skills.get(oid)
            if not req_set:
                continue
            total = len(req_set)
            matched = len(req_set & known_ids)
            pct = round((matched / max(1, total)) * 100.0, 1)
            ranked.append({
                "occupation_id": oid,
                "occupation": occ["occupation"],
                "industry": occ["industry"],
                "match_pct": pct,
                "matched_skills_count": matched,
                "total_required_skills": total,
            })
        ranked.sort(key=lambda x: (-x["match_pct"], -x["matched_skills_count"], x["occupation"]))
        return ranked[: max(1, min(20, top_n))]

    def list_skills(
        self,
        category: str | None = None,
        skill_type: str | None = None,
        search: str | None = None,
    ) -> list[dict[str, Any]]:
        rows = self.db.fetch_skills(category=category, skill_type=skill_type, search=search)
        return [SkillSummary(**r).model_dump() for r in rows]

    def get_occupation_skills(self, occupation_id: str) -> dict[str, Any]:
        res = self.db.fetch_occupation_skills(occupation_id)
        if res is None:
            raise APIHTTPError(404, "RESOURCE_NOT_FOUND", f"Unknown occupation: '{occupation_id}'")
        return OccupationSkillsResponse(**res).model_dump()

    def analyze_skill_gap(self, req: SkillGapAnalyzeRequest) -> dict[str, Any]:
        profile = {
            "student_id": req.student_id,
            "is_synthetic": req.is_synthetic,
            "skills": [s.model_dump() for s in req.skills],
        }
        weights = (
            PriorityWeights(**req.weights.model_dump())
            if req.weights is not None
            else None
        )
        try:
            analysis = self.engine.analyze(
                profile=profile,
                target_occupation=req.target_occupation,
                candidate_occupations=req.candidate_occupations,
                exclude_skill_types=req.exclude_skill_types,
                top_k=req.top_k,
                strict_validation=req.strict_validation,
                weights=weights,
                run_sensitivity=req.run_sensitivity,
            )
        except KeyError as exc:
            raise APIHTTPError(404, "RESOURCE_NOT_FOUND", str(exc).strip("'")) from exc
        except ValueError as exc:
            raise APIHTTPError(400, "INVALID_INPUT", str(exc)) from exc

        with self._db_lock:
            self.db.save_analysis_result(analysis, self.engine, profile)
        return SkillGapAnalysisResponse(**analysis).model_dump()

    def get_analysis(self, analysis_id: str) -> dict[str, Any]:
        row = self.db.fetch_analysis(analysis_id)
        if row is None:
            raise APIHTTPError(404, "RESOURCE_NOT_FOUND", f"Unknown analysis_id: '{analysis_id}'")
        return SkillGapAnalysisResponse(**row).model_dump()

    def get_student_recommendations(self, student_id: str) -> dict[str, Any]:
        row = self.db.fetch_latest_student_recommendations(student_id)
        if row is None:
            raise APIHTTPError(
                404, "RESOURCE_NOT_FOUND", f"No persisted analysis for student_id: '{student_id}'"
            )
        lp = row["learning_path"]
        return StudentRecommendationsResponse(
            analysis_id=row["analysis_id"],
            student_id=row["student_id"],
            target_occupation=row["target_occupation"],
            recommendations=row["priority_recommendations"],
            learning_path=lp,
            ordering_strategy=lp["ordering_strategy"],
            learning_resources_status=lp["learning_resources_status"],
            limitation_notice=lp["limitation_notice"],
        ).model_dump()

    def get_student_explanations(self, student_id: str) -> dict[str, Any]:
        row = self.db.fetch_latest_student_recommendations(student_id)
        if row is None:
            raise APIHTTPError(
                404, "RESOURCE_NOT_FOUND", f"No persisted analysis for student_id: '{student_id}'"
            )
        return StudentExplanationsResponse(
            analysis_id=row["analysis_id"],
            student_id=row["student_id"],
            target_occupation=row["target_occupation"],
            explanations=[rec["explanation"] for rec in row["priority_recommendations"]],
        ).model_dump()

    def build_openapi_schema(self) -> dict[str, Any]:
        schemas = {cls.__name__: cls.model_json_schema() for cls in COMPONENT_SCHEMAS}
        return {
            "openapi": "3.1.0",
            "info": {"title": API_TITLE, "version": API_VERSION},
            "paths": {
                "/health": {"get": {"summary": "Service & Graph Health"}},
                "/occupations": {"get": {"summary": "List Occupations"}},
                "/skills": {"get": {"summary": "List Taxonomy Skills"}},
                "/occupations/{occupation_id}/skills": {"get": {"summary": "Occupation Skill Demands"}},
                "/skill-gap/analyze": {"post": {"summary": "Analyze Student Skill Gap"}},
                "/skill-gap/{analysis_id}": {"get": {"summary": "Get Persisted Skill Gap Analysis"}},
                "/recommendations/{student_id}": {"get": {"summary": "Get Student Recommendations"}},
                "/recommendations/{student_id}/explanations": {
                    "get": {"summary": "Get 7-Part Recommendation Explanations"}
                },
            },
            "components": {"schemas": schemas},
        }


# ---------------------------------------------------------------------------
# Pure-Python ASGI 3.0 Fallback & Test Client
# ---------------------------------------------------------------------------


class _SimpleResponse:
    def __init__(self, status_code: int, body_bytes: bytes, headers: dict[str, str]) -> None:
        self.status_code = status_code
        self.content = body_bytes
        self.headers = headers

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="replace")

    def json(self) -> Any:
        return json.loads(self.text)


class SkillGraphASGIApp:
    """Lightweight pure-Python ASGI 3.0 router with Pydantic v2 & CORS."""

    def __init__(self, service: SkillGraphService) -> None:
        self.service = service

    def dispatch(
        self,
        method: str,
        path: str,
        query_params: dict[str, str] | None = None,
        body: bytes = b"",
    ) -> tuple[int, dict[str, str], bytes]:
        headers = {
            "content-type": "application/json",
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "*",
        }
        q = query_params or {}
        if method.upper() == "OPTIONS":
            return 204, headers, b""

        try:
            if method == "GET" and path == "/health":
                payload = self.service.get_health("asgi_pydantic_fallback")
                return 200, headers, json.dumps(payload).encode("utf-8")

            if method == "GET" and path == "/openapi.json":
                return 200, headers, json.dumps(self.service.build_openapi_schema()).encode("utf-8")

            if method == "GET" and path == "/occupations":
                payload = self.service.list_occupations(
                    industry=q.get("industry"), search=q.get("search")
                )
                return 200, headers, json.dumps(payload).encode("utf-8")

            if method == "GET" and path == "/majors":
                return 200, headers, json.dumps(self.service.list_majors()).encode("utf-8")

            if method == "GET" and path == "/real-jobs":
                return 200, headers, json.dumps(
                    self.service.list_real_jobs(occupation=q.get("occupation"))
                ).encode("utf-8")

            if method == "POST" and path == "/careers/match":
                try:
                    raw = json.loads(body.decode("utf-8") or "{}")
                except json.JSONDecodeError as exc:
                    return 422, headers, json.dumps({"detail": f"Invalid JSON: {exc}"}).encode("utf-8")
                skills_list = [str(s) for s in raw.get("skills", []) if str(s).strip()]
                top_n = int(raw.get("top_n", 5))
                return 200, headers, json.dumps(
                    self.service.match_best_careers(skills_list, top_n=top_n)
                ).encode("utf-8")

            if method == "GET" and path == "/skills":
                payload = self.service.list_skills(
                    category=q.get("category"),
                    skill_type=q.get("skill_type"),
                    search=q.get("search"),
                )
                return 200, headers, json.dumps(payload).encode("utf-8")

            m_occ = re.fullmatch(r"/occupations/([^/]+)/skills", path)
            if method == "GET" and m_occ:
                payload = self.service.get_occupation_skills(m_occ.group(1))
                return 200, headers, json.dumps(payload).encode("utf-8")

            if method == "POST" and path == "/skill-gap/analyze":
                try:
                    raw = json.loads(body.decode("utf-8") or "{}")
                except json.JSONDecodeError as exc:
                    return 422, headers, json.dumps({"detail": f"Invalid JSON: {exc}"}).encode("utf-8")
                try:
                    req = SkillGapAnalyzeRequest.model_validate(raw)
                except Exception as exc:
                    return 422, headers, json.dumps({"detail": str(exc)}).encode("utf-8")
                payload = self.service.analyze_skill_gap(req)
                return 200, headers, json.dumps(payload).encode("utf-8")

            m_gap = re.fullmatch(r"/skill-gap/([^/]+)", path)
            if method == "GET" and m_gap:
                payload = self.service.get_analysis(m_gap.group(1))
                return 200, headers, json.dumps(payload).encode("utf-8")

            m_rec_exp = re.fullmatch(r"/recommendations/([^/]+)/explanations", path)
            if method == "GET" and m_rec_exp:
                payload = self.service.get_student_explanations(m_rec_exp.group(1))
                return 200, headers, json.dumps(payload).encode("utf-8")

            m_rec = re.fullmatch(r"/recommendations/([^/]+)", path)
            if method == "GET" and m_rec:
                payload = self.service.get_student_recommendations(m_rec.group(1))
                return 200, headers, json.dumps(payload).encode("utf-8")

            raise APIHTTPError(404, "RESOURCE_NOT_FOUND", f"Route not found: {method} {path}")

        except APIHTTPError as exc:
            return exc.status_code, headers, json.dumps(exc.to_dict()).encode("utf-8")

    async def __call__(self, scope: dict[str, Any], receive: Callable, send: Callable) -> None:
        if scope["type"] != "http":
            return
        body_chunks: list[bytes] = []
        while True:
            event = await receive()
            if event["type"] == "http.request":
                body_chunks.append(event.get("body", b""))
                if not event.get("more_body", False):
                    break
            elif event["type"] == "http.disconnect":
                break

        raw_qs = scope.get("query_string", b"").decode("utf-8", errors="ignore")
        qs = {k: v[-1] for k, v in parse_qs(raw_qs).items() if v}
        status, resp_headers, resp_body = self.dispatch(
            method=scope.get("method", "GET"),
            path=scope.get("path", "/"),
            query_params=qs,
            body=b"".join(body_chunks),
        )
        await send({
            "type": "http.response.start",
            "status": status,
            "headers": [(k.encode("latin-1"), v.encode("latin-1")) for k, v in resp_headers.items()],
        })
        await send({"type": "http.response.body", "body": resp_body})


class SkillGraphTestClient:
    """Synchronous in-process HTTP test client for SkillGraphASGIApp."""

    def __init__(self, app: SkillGraphASGIApp) -> None:
        self.app = app

    def request(
        self,
        method: str,
        url: str,
        json_body: dict[str, Any] | None = None,
    ) -> _SimpleResponse:
        path, _, raw_qs = url.partition("?")
        qs = {k: v[-1] for k, v in parse_qs(raw_qs).items() if v}
        body = json.dumps(json_body).encode("utf-8") if json_body is not None else b""
        status, headers, resp_body = self.app.dispatch(method.upper(), path, qs, body)
        return _SimpleResponse(status, resp_body, headers)

    def get(self, url: str) -> _SimpleResponse:
        return self.request("GET", url)

    def post(self, url: str, json: dict[str, Any] | None = None) -> _SimpleResponse:  # noqa: A002
        return self.request("POST", url, json_body=json)


def create_app(db_path: str = ":memory:") -> Any:
    """Constructs either a native FastAPI app (when installed) or SkillGraphASGIApp."""
    service = SkillGraphService(db_path=db_path)

    if FASTAPI_INSTALLED:
        from fastapi import FastAPI  # type: ignore
        from fastapi.middleware.cors import CORSMiddleware  # type: ignore
        from fastapi.responses import JSONResponse  # type: ignore

        fastapi_app = FastAPI(title=API_TITLE, version=API_VERSION)
        fastapi_app.add_middleware(
            CORSMiddleware,
            allow_origins=["*"],
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

        @fastapi_app.exception_handler(APIHTTPError)
        async def _handle_api_error(_req: Any, exc: APIHTTPError) -> JSONResponse:
            return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

        @fastapi_app.get("/health", response_model=HealthResponse)
        def health() -> dict[str, Any]:
            return service.get_health("fastapi")

        @fastapi_app.get("/occupations", response_model=list[OccupationSummary])
        def occupations(industry: str | None = None, search: str | None = None) -> list[dict[str, Any]]:
            return service.list_occupations(industry=industry, search=search)

        @fastapi_app.get("/majors")
        def majors() -> list[dict[str, Any]]:
            return service.list_majors()

        @fastapi_app.get("/real-jobs")
        def real_jobs(occupation: str | None = None) -> list[dict[str, Any]]:
            return service.list_real_jobs(occupation=occupation)

        @fastapi_app.post("/careers/match")
        def careers_match(payload: dict[str, Any]) -> list[dict[str, Any]]:
            skills_list = [str(s) for s in payload.get("skills", []) if str(s).strip()]
            return service.match_best_careers(skills_list, top_n=int(payload.get("top_n", 5)))

        @fastapi_app.get("/skills", response_model=list[SkillSummary])
        def skills(
            category: str | None = None, skill_type: str | None = None, search: str | None = None
        ) -> list[dict[str, Any]]:
            return service.list_skills(category=category, skill_type=skill_type, search=search)

        @fastapi_app.get("/occupations/{occupation_id}/skills", response_model=OccupationSkillsResponse)
        def occupation_skills(occupation_id: str) -> dict[str, Any]:
            return service.get_occupation_skills(occupation_id)

        @fastapi_app.post("/skill-gap/analyze", response_model=SkillGapAnalysisResponse)
        def analyze(req: SkillGapAnalyzeRequest) -> dict[str, Any]:
            return service.analyze_skill_gap(req)

        @fastapi_app.get("/skill-gap/{analysis_id}", response_model=SkillGapAnalysisResponse)
        def get_analysis(analysis_id: str) -> dict[str, Any]:
            return service.get_analysis(analysis_id)

        @fastapi_app.get("/recommendations/{student_id}", response_model=StudentRecommendationsResponse)
        def get_recs(student_id: str) -> dict[str, Any]:
            return service.get_student_recommendations(student_id)

        @fastapi_app.get(
            "/recommendations/{student_id}/explanations", response_model=StudentExplanationsResponse
        )
        def get_explanations(student_id: str) -> dict[str, Any]:
            return service.get_student_explanations(student_id)

        return fastapi_app

    return SkillGraphASGIApp(service)


app = create_app(db_path=os.environ.get("SKILLGRAPH_SQLITE_PATH", ":memory:"))


def _run_stdlib_http_server(host: str, port: int) -> None:
    """Fallback HTTP server so the Next.js frontend can connect even without uvicorn."""
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    asgi_app = app if isinstance(app, SkillGraphASGIApp) else SkillGraphASGIApp(SkillGraphService())

    class _Handler(BaseHTTPRequestHandler):
        def _handle(self, method: str) -> None:
            path, _, raw_qs = self.path.partition("?")
            qs = {k: v[-1] for k, v in parse_qs(raw_qs).items() if v}
            length = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(length) if length > 0 else b""
            status, resp_headers, resp_body = asgi_app.dispatch(method, path, qs, body)
            self.send_response(status)
            for k, v in resp_headers.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(resp_body)

        def do_GET(self) -> None:  # noqa: N802
            self._handle("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._handle("POST")

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._handle("OPTIONS")

    server = ThreadingHTTPServer((host, port), _Handler)
    print(f"SkillGraph API listening on http://{host}:{port} (stdlib HTTP fallback)")
    server.serve_forever()


if __name__ == "__main__":
    host = os.environ.get("SKILLGRAPH_API_HOST", "127.0.0.1")
    port = int(os.environ.get("SKILLGRAPH_API_PORT", "8000"))
    if importlib.util.find_spec("uvicorn") is not None and FASTAPI_INSTALLED:
        import uvicorn  # type: ignore

        uvicorn.run(app, host=host, port=port)
    else:
        _run_stdlib_http_server(host, port)
