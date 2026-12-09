export const API_BASE_URL =
  process.env.NEXT_PUBLIC_SKILLGRAPH_API_URL ?? "http://127.0.0.1:8000";

export interface OccupationSummary {
  occupation_id: string;
  occupation: string;
  industry: string;
  posting_count: number;
}

export interface PriorityCalculation {
  priority_score: number;
  formula: string;
  components: {
    G_gap_importance: number;
    O_external_opportunity: number;
    D_dependency_importance: number | null;
    D_status: string;
    C_learning_cost: number | null;
    C_status: string;
  };
}

export interface StructuredExplanation {
  skill: string;
  skill_id: string;
  why_identified: string;
  occupation_requirement_role: string;
  student_profile_status: string;
  importance_assessment: string;
  multi_occupation_relevance: string;
  priority_calculation: PriorityCalculation;
  supporting_evidence?: {
    job_postings_demanding: number;
    occupation_total_postings: number;
    demand_share: number;
    external_required_occupations: string[];
    external_preferred_occupations: string[];
    co_occurring_skills: Array<{
      skill_id: string;
      canonical_skill: string;
      co_occurrence_count: number;
      relationship_tag: string;
    }>;
    dataset_provenance: string;
  };
}

export interface SkillRecommendationItem {
  rank: number;
  skill_id: string;
  canonical_skill: string;
  skill_category: string;
  skill_type: string;
  requirement_type: string;
  profile_status: string;
  priority_score: number;
  priority_tier: string;
  learning_stage: string;
  explanation: StructuredExplanation;
}

export interface SkillGapAnalysisResponse {
  analysis_id: string;
  student_id: string;
  is_synthetic_profile: boolean;
  target_occupation: {
    occupation_id: string;
    occupation: string;
    industry: string;
    total_postings_analyzed: number;
  };
  coverage_metrics: {
    required_skill_coverage: number;
    overall_weighted_coverage: number;
    skill_gap_score: number;
    possessed_count: number;
    partially_demonstrated_count: number;
    missing_required_count: number;
    missing_preferred_count: number;
  };
  priority_recommendations: SkillRecommendationItem[];
  learning_path: {
    ordering_strategy: string;
    prerequisite_graph_status: string;
    learning_resources_status: string;
    limitation_notice: string;
    stages?: Array<{
      stage: string;
      skills: Array<{
        skill_id: string;
        canonical_skill: string;
        priority_tier: string;
      }>;
    }>;
  };
}

export interface CourseRef {
  course_code: string;
  course_title: string;
}

export interface MajorSummary {
  major_id: string;
  major_name: string;
  institution_name: string;
  degree_level: string;
  course_count: number;
  skills: string[];
  skill_courses?: Record<string, CourseRef[]>;
}

export interface CareerMatchItem {
  occupation_id: string;
  occupation: string;
  industry: string;
  match_pct: number;
  matched_skills_count: number;
  total_required_skills: number;
}

export async function matchCareers(skills: string[], topN = 5): Promise<CareerMatchItem[]> {
  const res = await fetch(`${API_BASE_URL}/careers/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ skills, top_n: topN }),
  });
  if (!res.ok) throw new Error(`Failed to match careers (${res.status})`);
  return res.json();
}

export async function fetchMajors(): Promise<MajorSummary[]> {
  const res = await fetch(`${API_BASE_URL}/majors`);
  if (!res.ok) throw new Error(`Failed to load majors (${res.status})`);
  return res.json();
}

export interface RealJobItem {
  job_id: string;
  occupation: string;
  job_title: string;
  company_name: string;
  location: string;
  country: string;
  seniority_level: string;
  source_name: string;
  source_url: string;
  extracted_skills: string[];
}

export async function fetchRealJobs(occupation = ""): Promise<RealJobItem[]> {
  const q = occupation ? `?occupation=${encodeURIComponent(occupation)}` : "";
  const res = await fetch(`${API_BASE_URL}/real-jobs${q}`);
  if (!res.ok) throw new Error(`Failed to load real jobs (${res.status})`);
  return res.json();
}

export async function fetchOccupations(search = ""): Promise<OccupationSummary[]> {
  const q = search ? `?search=${encodeURIComponent(search)}` : "";
  const res = await fetch(`${API_BASE_URL}/occupations${q}`);
  if (!res.ok) throw new Error(`Failed to load occupations (${res.status})`);
  return res.json();
}

export interface SkillCatalogItem {
  skill_id: string;
  canonical_skill: string;
  skill_category: string;
  skill_type: string;
}

export async function fetchSkills(search = ""): Promise<SkillCatalogItem[]> {
  const q = search ? `?search=${encodeURIComponent(search)}` : "";
  const res = await fetch(`${API_BASE_URL}/skills${q}`);
  if (!res.ok) throw new Error(`Failed to load skills (${res.status})`);
  return res.json();
}

export interface OccupationSkillItem {
  skill_id: string;
  canonical_skill: string;
  skill_category: string;
  skill_type: string;
  job_count: number;
  required_count: number;
  preferred_count: number;
  occupation_total_postings: number;
  demand_share: number;
}

export interface OccupationSkillsResponse {
  occupation_id: string;
  occupation: string;
  industry: string;
  total_skills: number;
  required_skills: OccupationSkillItem[];
  preferred_only_skills: OccupationSkillItem[];
  all_skills: OccupationSkillItem[];
}

export async function fetchOccupationSkills(
  occupationId: string
): Promise<OccupationSkillsResponse> {
  const res = await fetch(
    `${API_BASE_URL}/occupations/${encodeURIComponent(occupationId)}/skills`
  );
  if (!res.ok) throw new Error(`Failed to load occupation skills (${res.status})`);
  return res.json();
}

export async function analyzeSkillGap(
  payload: {
    student_id: string;
    target_occupation: string;
    skills: Array<{ skill: string; proficiency_level: string }>;
    exclude_skill_types: string[];
    top_k: number;
  },
  timeoutMs = 45000
): Promise<SkillGapAnalysisResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}/skill-gap/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, is_synthetic: true }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail ?? `Analysis failed (${res.status})`);
    }
    return res.json();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Analysis request timed out. The backend server may still be waking up — please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
