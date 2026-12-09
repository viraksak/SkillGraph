"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  analyzeSkillGap,
  API_BASE_URL,
  CareerMatchItem,
  CourseRef,
  fetchMajors,
  fetchOccupations,
  fetchOccupationSkills,
  fetchRealJobs,
  fetchSkills,
  MajorSummary,
  matchCareers,
  OccupationSkillItem,
  OccupationSummary,
  RealJobItem,
  SkillCatalogItem,
  SkillGapAnalysisResponse,
  SkillRecommendationItem,
} from "../lib/api";
import SkillGraphCanvas, {
  GraphFilterMode,
  GraphNodeInfo,
} from "./SkillGraphCanvas";
import CareerMarquee from "./CareerMarquee";

const FILTER_MODES: GraphFilterMode[] = [
  "All",
  "Required",
  "Preferred",
  "Missing",
  "Possessed",
];

const QUICK_CAREERS = [
  "Data Analyst",
  "Business Intelligence Analyst",
  "Data Scientist",
  "Data Engineer",
  "Machine Learning Engineer",
  "Software Developer",
];

const MAJOR_PRESET_SKILLS: Record<string, string[]> = {
  "Computer Science": ["Python", "SQL", "Git", "Data Structures", "Algorithms"],
  "Data Science": ["Python", "SQL", "Statistics", "Machine Learning", "Data Analysis"],
  "Software Engineering": ["Python", "JavaScript", "Git", "Docker", "REST API"],
  "Business Analytics": ["SQL", "Microsoft Excel", "Power BI", "Tableau", "Data Analysis"],
  "Cybersecurity": ["Network Security", "Linux", "Python", "SIEM", "Risk Management"],
  "Information Systems": ["SQL", "Database Management", "System Design", "Project Management", "Python"],
};

const QUICK_EXAMPLES = [
  {
    label: "CS Student → Data Analyst",
    major: "Computer Science",
    career: "Data Analyst",
  },
  {
    label: "Data Science → ML Engineer",
    major: "Data Science",
    career: "Machine Learning Engineer",
  },
  {
    label: "Business → BI Analyst",
    major: "Business Analytics",
    career: "Business Intelligence Analyst",
  },
];

const EMPTY_RECOMMENDATIONS: SkillRecommendationItem[] = [];

type SkillItem = { skill: string; proficiency_level: "beginner" | "intermediate" | "advanced" };
type LearningProgressStatus = "todo" | "learning" | "done";

export default function SkillGapDashboard() {
  const [majors, setMajors] = useState<MajorSummary[]>([]);
  const [majorInput, setMajorInput] = useState<string>("Computer Science");
  const [showExplorer, setShowExplorer] = useState<boolean>(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileGraphPanel, setMobileGraphPanel] = useState<"filters" | "insights" | null>(null);
  const [replayKey, setReplayKey] = useState<number>(0);

  const [occupations, setOccupations] = useState<OccupationSummary[]>([]);
  const [targetOccupation, setTargetOccupation] = useState("Data Analyst");
  const [occSkills, setOccSkills] = useState<OccupationSkillItem[]>([]);
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalogItem[]>([]);
  const [studentId] = useState("SYNTHETIC_UI_STUDENT_01");
  const [selectedSkills, setSelectedSkills] = useState<SkillItem[]>([
    { skill: "Python", proficiency_level: "intermediate" },
    { skill: "SQL", proficiency_level: "beginner" },
    { skill: "Communication", proficiency_level: "advanced" },
  ]);
  const [newSkillText, setNewSkillText] = useState("");
  const [showSkillEditor, setShowSkillEditor] = useState(false);
  const [excludeLanguage, setExcludeLanguage] = useState(true);
  const [result, setResult] = useState<SkillGapAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const occSkillsCacheRef = useRef<Map<string, OccupationSkillItem[]>>(new Map());
  const analysisCacheRef = useRef<Map<string, SkillGapAnalysisResponse>>(new Map());
  const inFlightAnalysisRef = useRef<Map<string, Promise<SkillGapAnalysisResponse>>>(new Map());

  const [filterMode, setFilterMode] = useState<GraphFilterMode>("All");
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [clusters, setClusters] = useState<
    Array<{ name: string; color: string; count: number }>
  >([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [focusSkillName, setFocusSkillName] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeInfo | null>(null);
  const [expandedRecId, setExpandedRecId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"graph" | "roadmap" | "compare" | "insights">("graph");
  const [progressMap, setProgressMap] = useState<Record<string, LearningProgressStatus>>({});
  const [proofSkillName, setProofSkillName] = useState<string | null>(null);
  const [bestCareers, setBestCareers] = useState<CareerMatchItem[]>([]);
  const [allRealJobs, setAllRealJobs] = useState<RealJobItem[]>([]);
  const [insightsLoading, setInsightsLoading] = useState<boolean>(false);

  const [compareCareerA, setCompareCareerA] = useState<string>("Data Analyst");
  const [compareCareerB, setCompareCareerB] = useState<string>("Data Scientist");
  const [compareSkillsA, setCompareSkillsA] = useState<OccupationSkillItem[]>([]);
  const [compareSkillsB, setCompareSkillsB] = useState<OccupationSkillItem[]>([]);
  const [realJobsA, setRealJobsA] = useState<RealJobItem[]>([]);
  const [realJobsB, setRealJobsB] = useState<RealJobItem[]>([]);
  const [compareLoading, setCompareLoading] = useState<boolean>(false);

  useEffect(() => {
    fetch(`${API_BASE_URL}/health`).catch(() => {});
    fetchOccupations()
      .then((list) => {
        setOccupations(list);
        if (list.length > 0 && !list.some((o) => o.occupation === targetOccupation)) {
          setTargetOccupation(list[0].occupation);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

    fetchSkills()
      .then(setSkillCatalog)
      .catch(() => {});

    fetchMajors()
      .then((list) => {
        setMajors(list);
        if (list.length > 0) {
          setMajorInput(list[0].major_name);
          if (list[0].skills.length > 0) {
            setSelectedSkills(
              list[0].skills.map((s) => ({
                skill: s,
                proficiency_level: "intermediate",
              }))
            );
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const cacheKey = targetOccupation.trim().toLowerCase();
    if (!cacheKey) return;

    try {
      const saved = localStorage.getItem(`skillgraph_progress_${targetOccupation}`);
      setProgressMap(saved ? JSON.parse(saved) : {});
    } catch {
      setProgressMap({});
    }

    const cached = occSkillsCacheRef.current.get(cacheKey);
    if (cached) {
      setOccSkills(cached);
      setSelectedCluster(null);
      setSelectedNode(null);
      return;
    }

    const match = occupations.find((o) => o.occupation === targetOccupation);
    const idOrName = match?.occupation_id || targetOccupation;
    if (!idOrName) return;
    let cancelled = false;
    fetchOccupationSkills(idOrName)
      .then((res) => {
        if (cancelled) return;
        occSkillsCacheRef.current.set(cacheKey, res.all_skills);
        setOccSkills(res.all_skills);
        setSelectedCluster(null);
        setSelectedNode(null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [targetOccupation, occupations]);

  function cycleSkillProgress(skillName: string) {
    const key = skillName.trim().toLowerCase();
    const order: LearningProgressStatus[] = ["todo", "learning", "done"];
    setProgressMap((prev) => {
      const curr = prev[key] ?? "todo";
      const next = order[(order.indexOf(curr) + 1) % order.length];
      const updated = { ...prev, [key]: next };
      try {
        localStorage.setItem(
          `skillgraph_progress_${targetOccupation}`,
          JSON.stringify(updated)
        );
      } catch {
        /* ignore storage quota errors */
      }
      return updated;
    });
  }

  function getSkillProgress(skillName: string): LearningProgressStatus {
    return progressMap[skillName.trim().toLowerCase()] ?? "todo";
  }

  useEffect(() => {
    if (viewMode !== "compare" || occupations.length === 0) return;
    const occA = occupations.find((o) => o.occupation === compareCareerA);
    const occB = occupations.find((o) => o.occupation === compareCareerB);
    setCompareLoading(true);
    Promise.all([
      fetchOccupationSkills(occA?.occupation_id || compareCareerA),
      fetchOccupationSkills(occB?.occupation_id || compareCareerB),
    ])
      .then(([resA, resB]) => {
        setCompareSkillsA(resA.all_skills);
        setCompareSkillsB(resB.all_skills);
      })
      .catch(() => {})
      .finally(() => setCompareLoading(false));

    Promise.all([
      fetchRealJobs(compareCareerA).catch(() => [] as RealJobItem[]),
      fetchRealJobs(compareCareerB).catch(() => [] as RealJobItem[]),
    ]).then(([rA, rB]) => {
      setRealJobsA(rA);
      setRealJobsB(rB);
    });
  }, [viewMode, compareCareerA, compareCareerB, occupations]);

  const proofRec = useMemo(() => {
    if (!proofSkillName || !result) return undefined;
    return result.priority_recommendations.find(
      (r) => r.canonical_skill.toLowerCase() === proofSkillName.toLowerCase()
    );
  }, [proofSkillName, result]);

  const proofOccSkill = useMemo(() => {
    if (!proofSkillName) return undefined;
    return occSkills.find(
      (s) => s.canonical_skill.toLowerCase() === proofSkillName.toLowerCase()
    );
  }, [proofSkillName, occSkills]);

  const skillToCoursesMap = useMemo(() => {
    const map: Record<string, CourseRef[]> = {};
    for (const m of majors) {
      if (!m.skill_courses) continue;
      for (const [sk, list] of Object.entries(m.skill_courses)) {
        const key = sk.toLowerCase();
        map[key] = [...(map[key] ?? []), ...list];
      }
    }
    return map;
  }, [majors]);

  useEffect(() => {
    const names = selectedSkills.map((s) => s.skill);
    if (names.length === 0) {
      setBestCareers([]);
      return;
    }
    const timer = setTimeout(() => {
      matchCareers(names, 5)
        .then(setBestCareers)
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [selectedSkills]);

  useEffect(() => {
    if (viewMode !== "insights" || allRealJobs.length > 0) return;
    setInsightsLoading(true);
    fetchRealJobs("")
      .then(setAllRealJobs)
      .catch(() => {})
      .finally(() => setInsightsLoading(false));
  }, [viewMode, allRealJobs.length]);

  const proofDrawer = proofSkillName ? (
    <aside
      aria-label="Job-Market Proof"
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        width: "min(380px, 100vw)",
        background: "#ffffff",
        borderLeft: "1px solid #e2e8f0",
        boxShadow: "-12px 0 36px rgba(15, 23, 42, 0.12)",
        zIndex: 60,
        padding: 22,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 16,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "#4f46e5", letterSpacing: "0.06em" }}>
          JOB-MARKET PROOF
        </span>
        <button
          type="button"
          onClick={() => setProofSkillName(null)}
          aria-label="Close drawer"
          style={{ background: "none", border: 0, fontSize: 20, color: "#64748b", cursor: "pointer" }}
        >
          ×
        </button>
      </div>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>{proofSkillName}</h2>
        <p style={{ fontSize: 12.5, color: "#64748b", marginTop: 4 }}>
          Evidence from {targetOccupation} job postings & cross-occupation graph
        </p>
      </div>
      <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>
          DEMAND IN {targetOccupation.toUpperCase()}
        </div>
        {proofOccSkill ? (
          <>
            <div style={{ fontSize: 24, fontWeight: 800, color: "#4f46e5" }}>
              {(proofOccSkill.demand_share * 100).toFixed(1)}%
            </div>
            <div style={{ fontSize: 12, color: "#334155", marginTop: 2 }}>
              Found in <strong>{proofOccSkill.job_count}</strong> of{" "}
              <strong>{proofOccSkill.occupation_total_postings}</strong> postings (
              {proofOccSkill.required_count} required · {proofOccSkill.preferred_count} preferred)
            </div>
          </>
        ) : (
          <div style={{ fontSize: 12.5, color: "#475569" }}>No direct demand record for this role.</div>
        )}
      </div>
      {proofRec && (
        <>
          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>
              OTHER CAREERS THIS UNLOCKS (O(s) = {proofRec.explanation.priority_calculation.components.O_external_opportunity.toFixed(3)})
            </div>
            <p style={{ fontSize: 12.5, color: "#334155", marginBottom: 8 }}>
              {proofRec.explanation.multi_occupation_relevance}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(proofRec.explanation.supporting_evidence?.external_required_occupations ?? []).map((occ) => (
                <span key={occ} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 999, background: "#eef2ff", color: "#3730a3", fontWeight: 600 }}>
                  {occ}
                </span>
              ))}
            </div>
          </div>
          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>
              CO-OCCURRING SKILLS (STATISTICAL, NOT PREREQUISITE)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(proofRec.explanation.supporting_evidence?.co_occurring_skills ?? []).map((co) => (
                <span key={co.skill_id} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 999, background: "#ffffff", border: "1px solid #cbd5e1", color: "#0f172a", fontWeight: 600 }}>
                  {co.canonical_skill} ({co.co_occurrence_count})
                </span>
              ))}
            </div>
          </div>
        </>
      )}
      {(skillToCoursesMap[proofSkillName.toLowerCase()]?.length ?? 0) > 0 && (
        <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#166534", marginBottom: 6 }}>
            TAUGHT IN REAL UNIVERSITY COURSES
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {skillToCoursesMap[proofSkillName.toLowerCase()].map((c) => (
              <div key={c.course_code} style={{ fontSize: 12, color: "#14532d", fontWeight: 600 }}>
                {c.course_code} — {c.course_title}
              </div>
            ))}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => cycleSkillProgress(proofSkillName)}
        style={{
          marginTop: "auto",
          padding: "10px 14px",
          borderRadius: 9,
          border: 0,
          background: "#4f46e5",
          color: "#ffffff",
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Status: {getSkillProgress(proofSkillName).toUpperCase()} (Click to Toggle)
      </button>
    </aside>
  ) : null;

  const matchedDbMajor = useMemo(() => {
    const q = majorInput.trim().toLowerCase();
    if (!q) return undefined;
    return majors.find((m) => m.major_name.toLowerCase() === q);
  }, [majorInput, majors]);

  function applyMajorName(name: string) {
    setMajorInput(name);
    const dbMatch = majors.find(
      (m) => m.major_name.toLowerCase() === name.trim().toLowerCase()
    );
    if (dbMatch && dbMatch.skills.length > 0) {
      setSelectedSkills(
        dbMatch.skills.map((s) => ({ skill: s, proficiency_level: "intermediate" }))
      );
      return;
    }
    const presetKey = Object.keys(MAJOR_PRESET_SKILLS).find(
      (k) => k.toLowerCase() === name.trim().toLowerCase()
    );
    if (presetKey) {
      setSelectedSkills(
        MAJOR_PRESET_SKILLS[presetKey].map((s) => ({
          skill: s,
          proficiency_level: "intermediate",
        }))
      );
    }
  }

  function cycleProficiency(skillName: string) {
    const order: SkillItem["proficiency_level"][] = [
      "beginner",
      "intermediate",
      "advanced",
    ];
    setSelectedSkills((prev) =>
      prev.map((item) => {
        if (item.skill !== skillName) return item;
        const next = order[(order.indexOf(item.skill ? item.proficiency_level : "beginner") + 1) % order.length];
        return { ...item, proficiency_level: next };
      })
    );
  }

  function removeSkill(skillName: string) {
    setSelectedSkills((prev) => prev.filter((item) => item.skill !== skillName));
  }

  function handleAddSkill(skillToAdd?: string) {
    const raw = (skillToAdd ?? newSkillText).trim();
    if (!raw) return;
    const exactMatch = skillCatalog.find(
      (s) => s.canonical_skill.toLowerCase() === raw.toLowerCase()
    );
    const trimmed = exactMatch ? exactMatch.canonical_skill : raw;
    if (!selectedSkills.some((s) => s.skill.toLowerCase() === trimmed.toLowerCase())) {
      setSelectedSkills((prev) => [
        ...prev,
        { skill: trimmed, proficiency_level: "intermediate" },
      ]);
    }
    if (!skillToAdd) setNewSkillText("");
  }

  function toggleTargetSkill(skillName: string) {
    const exists = selectedSkills.some(
      (s) => s.skill.toLowerCase() === skillName.toLowerCase()
    );
    if (exists) {
      setSelectedSkills((prev) =>
        prev.filter((s) => s.skill.toLowerCase() !== skillName.toLowerCase())
      );
    } else {
      setSelectedSkills((prev) => [
        ...prev,
        { skill: skillName, proficiency_level: "intermediate" },
      ]);
    }
  }

  const skillSuggestions = useMemo(() => {
    const q = newSkillText.trim().toLowerCase();
    if (!q) return [];
    return skillCatalog
      .filter(
        (s) =>
          s.canonical_skill.toLowerCase().includes(q) &&
          !selectedSkills.some(
            (sel) => sel.skill.toLowerCase() === s.canonical_skill.toLowerCase()
          )
      )
      .slice(0, 6);
  }, [newSkillText, skillCatalog, selectedSkills]);

  const parsedKnownNames = useMemo(() => {
    const base = selectedSkills.map((s) => s.skill);
    const doneExtras = Object.entries(progressMap)
      .filter(([, st]) => st === "done")
      .map(([name]) => name);
    return Array.from(new Set([...base, ...doneExtras]));
  }, [selectedSkills, progressMap]);

  const liveReadiness = useMemo(() => {
    if (!result) return null;
    const cm = result.coverage_metrics;
    const recs = result.priority_recommendations;
    let doneCount = 0;
    let learningCount = 0;
    let doneReqCount = 0;
    for (const r of recs) {
      const st = progressMap[r.canonical_skill.trim().toLowerCase()] ?? "todo";
      if (st === "done") {
        doneCount += 1;
        if (r.requirement_type === "required") doneReqCount += 1;
      } else if (st === "learning") {
        learningCount += 1;
      }
    }
    const denom = Math.max(1, recs.length);
    const bonusWeighted = ((doneCount + 0.5 * learningCount) / denom) * (1 - cm.overall_weighted_coverage);
    const weightedPct = Math.min(100, Math.round((cm.overall_weighted_coverage + bonusWeighted) * 100));
    const totalReq = Math.max(1, cm.possessed_count + cm.missing_required_count);
    const reqPct = Math.min(
      100,
      Math.round(
        (cm.required_skill_coverage + (doneReqCount / totalReq) * (1 - cm.required_skill_coverage)) * 100
      )
    );
    return {
      weightedPct,
      reqPct,
      possessed: cm.possessed_count + doneCount,
      missingReq: Math.max(0, cm.missing_required_count - doneReqCount),
      doneCount,
      learningCount,
    };
  }, [result, progressMap]);

  const handleClustersComputed = useCallback(
    (c: Array<{ name: string; color: string; count: number }>) => {
      setClusters(c);
    },
    []
  );

  const buildAnalysisKey = useCallback(
    (career: string, skillsToUse: SkillItem[], excludeLang: boolean) => {
      const normalizedSkills = skillsToUse
        .map((s) => `${s.skill.trim().toLowerCase()}:${s.proficiency_level}`)
        .sort()
        .join("|");
      return `${career.trim().toLowerCase()}::${excludeLang ? "1" : "0"}::${normalizedSkills}`;
    },
    []
  );

  const getOrFetchAnalysis = useCallback(
    (career: string, skillsToUse: SkillItem[]): Promise<SkillGapAnalysisResponse> => {
      const key = buildAnalysisKey(career, skillsToUse, excludeLanguage);
      const cached = analysisCacheRef.current.get(key);
      if (cached) {
        return Promise.resolve(cached);
      }
      const existing = inFlightAnalysisRef.current.get(key);
      if (existing) {
        return existing;
      }
      const reqPromise = analyzeSkillGap({
        student_id: studentId,
        target_occupation: career,
        skills: skillsToUse,
        exclude_skill_types: excludeLanguage ? ["Language"] : [],
        top_k: 10,
      })
        .then((data) => {
          analysisCacheRef.current.set(key, data);
          return data;
        })
        .finally(() => {
          inFlightAnalysisRef.current.delete(key);
        });
      inFlightAnalysisRef.current.set(key, reqPromise);
      return reqPromise;
    },
    [buildAnalysisKey, excludeLanguage, studentId]
  );

  // Silently warm/prefetch the current selection while on the Explorer view
  useEffect(() => {
    if (!showExplorer || !targetOccupation || occupations.length === 0) return;
    const key = buildAnalysisKey(targetOccupation, selectedSkills, excludeLanguage);
    if (analysisCacheRef.current.has(key) || inFlightAnalysisRef.current.has(key)) return;
    const timer = setTimeout(() => {
      void getOrFetchAnalysis(targetOccupation, selectedSkills).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [showExplorer, targetOccupation, selectedSkills, excludeLanguage, occupations.length, buildAnalysisKey, getOrFetchAnalysis]);

  async function runAnalysisWith(career: string, skillsToUse: SkillItem[]) {
    setError(null);
    const key = buildAnalysisKey(career, skillsToUse, excludeLanguage);
    const cached = analysisCacheRef.current.get(key);
    if (cached) {
      setResult(cached);
      if (cached.priority_recommendations.length > 0) {
        setExpandedRecId(cached.priority_recommendations[0].skill_id);
      }
      setShowExplorer(false);
      setReplayKey((k) => k + 1);
      return;
    }

    setLoading(true);
    setSlowLoading(false);
    const slowTimer = setTimeout(() => setSlowLoading(true), 3000);
    try {
      const data = await getOrFetchAnalysis(career, skillsToUse);
      setResult(data);
      if (data.priority_recommendations.length > 0) {
        setExpandedRecId(data.priority_recommendations[0].skill_id);
      }
      setShowExplorer(false);
      setReplayKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(slowTimer);
      setSlowLoading(false);
      setLoading(false);
    }
  }

  async function handleAnalyze(e?: React.FormEvent) {
    if (e) e.preventDefault();
    await runAnalysisWith(targetOccupation, selectedSkills);
  }

  async function handleQuickExample(example: (typeof QUICK_EXAMPLES)[number]) {
    setMajorInput(example.major);
    setTargetOccupation(example.career);
    const dbMatch = majors.find(
      (m) => m.major_name.toLowerCase() === example.major.toLowerCase()
    );
    const presetSkills =
      dbMatch && dbMatch.skills.length > 0
        ? dbMatch.skills
        : MAJOR_PRESET_SKILLS[example.major] ?? [];
    const nextSkills: SkillItem[] = presetSkills.map((s) => ({
      skill: s,
      proficiency_level: "intermediate",
    }));
    setSelectedSkills(nextSkills);
    await runAnalysisWith(example.career, nextSkills);
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const match = occSkills.find((s) =>
        s.canonical_skill.toLowerCase().includes(q)
      );
      if (match) {
        setFocusSkillName(match.canonical_skill);
      }
    }
  }

  const selectedRec: SkillRecommendationItem | undefined = useMemo(() => {
    if (!selectedNode || !result) return undefined;
    return result.priority_recommendations.find(
      (r) => r.canonical_skill.toLowerCase() === selectedNode.name.toLowerCase()
    );
  }, [selectedNode, result]);

  /* ---------------- PROFESSIONAL LIGHT WEBSITE VIEW ---------------- */
  if (showExplorer) {
    const popularMajors = Array.from(
      new Set([
        ...majors.map((m) => m.major_name),
        ...Object.keys(MAJOR_PRESET_SKILLS),
      ])
    );

    return (
      <div className="sg-explorer" style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a" }}>
        {/* Sticky Top Navigation */}
        <nav
          className="sg-explorer-nav"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 40,
            background: "rgba(255, 255, 255, 0.9)",
            backdropFilter: "blur(10px)",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <div
            className="sg-explorer-nav-inner"
            style={{
              maxWidth: 1120,
              margin: "0 auto",
              padding: "14px 24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            <div className="sg-explorer-brand" style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img
                src="/logo.svg"
                alt="SkillGraph logo"
                width={32}
                height={32}
                style={{ borderRadius: 8, display: "block" }}
              />
              <strong style={{ fontSize: 17, letterSpacing: "-0.02em" }}>SkillGraph</strong>
              <span
                className="sg-nav-badge"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: "#4f46e5",
                  background: "#eef2ff",
                  padding: "3px 8px",
                  borderRadius: 999,
                }}
              >
                Career Intelligence
              </span>
            </div>

            <button
              type="button"
              className="sg-mobile-nav-toggle"
              aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileNavOpen}
              aria-controls="sg-explorer-nav-links"
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>

            <div
              id="sg-explorer-nav-links"
              className={`sg-explorer-nav-links${mobileNavOpen ? " is-open" : ""}`}
              style={{ display: "flex", alignItems: "center", gap: 22, fontSize: 13, fontWeight: 500, color: "#475569" }}
            >
              <a className="sg-nav-link" href="#explorer" onClick={() => setMobileNavOpen(false)} style={{ color: "inherit", textDecoration: "none" }}>
                Explorer
              </a>
              <a className="sg-nav-link" href="#how-it-works" onClick={() => setMobileNavOpen(false)} style={{ color: "inherit", textDecoration: "none" }}>
                How It Works
              </a>
              <a className="sg-nav-link" href="#methodology" onClick={() => setMobileNavOpen(false)} style={{ color: "inherit", textDecoration: "none" }}>
                Methodology
              </a>
              <a className="sg-nav-link" href="#team" onClick={() => setMobileNavOpen(false)} style={{ color: "inherit", textDecoration: "none" }}>
                Team
              </a>
              <button
                type="button"
                className="sg-nav-cta"
                onClick={() => {
                  setMobileNavOpen(false);
                  void handleAnalyze();
                }}
                disabled={loading}
                style={{
                  background: "#0f172a",
                  color: "#ffffff",
                  padding: "8px 15px",
                  borderRadius: 8,
                  border: 0,
                  fontWeight: 600,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {loading ? "Loading..." : "Launch Graph →"}
              </button>
            </div>
          </div>
        </nav>

        {/* Hero Section */}
        <header
          className="sg-explorer-hero"
          style={{
            background: "linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)",
            borderBottom: "1px solid #e2e8f0",
            padding: "56px 24px 44px",
          }}
        >
          <div className="sg-explorer-hero-inner" style={{ maxWidth: 1120, margin: "0 auto", textAlign: "center" }}>
            <div
              className="sg-explorer-eyebrow"
              style={{
                display: "inline-block",
                background: "#eef2ff",
                color: "#4338ca",
                fontWeight: 700,
                fontSize: 11.5,
                padding: "5px 12px",
                borderRadius: 999,
                marginBottom: 16,
              }}
            >
              KNOWLEDGE GRAPH · NLP SKILL EXTRACTION · EXPLAINABLE LEARNING PATHS
            </div>
            <h1
              className="sg-explorer-title"
              style={{
                fontSize: "clamp(28px, 4vw, 44px)",
                fontWeight: 800,
                lineHeight: 1.15,
                letterSpacing: "-0.03em",
                color: "#0f172a",
                maxWidth: 780,
                margin: "0 auto",
              }}
            >
              Bridge Your University Major to Your Target Career
            </h1>
            <p
              className="sg-explorer-description"
              style={{
                fontSize: 15.5,
                color: "#475569",
                maxWidth: 660,
                margin: "14px auto 28px",
                lineHeight: 1.6,
              }}
            >
              Type any university major you want to explore, choose your target occupation, and visualize your personalized skill gaps and priority learning path in an interactive Knowledge Graph.
            </p>

            {/* Trust / Metrics Bar */}
            <div
              className="sg-stat-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: 12,
                maxWidth: 760,
                margin: "0 auto",
              }}
            >
              {[
                ["53", "Target Occupations"],
                ["230", "Canonical Skills"],
                ["2,000+", "Job Postings Analyzed"],
                ["7-Part", "Transparent Explanations"],
              ].map(([val, label]) => (
                <div
                  key={label}
                  className="sg-stat-card"
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 20, fontWeight: 800, color: "#4f46e5" }}>{val}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{label}</div>
                </div>
              ))}
            </div>
            <CareerMarquee />
          </div>
        </header>

        {/* Interactive Explorer Form */}
        <main id="explorer" className="sg-explorer-main" style={{ maxWidth: 1040, margin: "0 auto", padding: "32px 24px" }}>
          {/* 1-Click Quick Examples */}
          <div className="sg-quick-examples" style={{ display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }}>Try 1-click demo:</span>
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                className="sg-quick-example"
                type="button"
                disabled={loading}
                onClick={() => handleQuickExample(ex)}
                style={{
                  padding: "6px 13px",
                  borderRadius: 999,
                  background: "#ffffff",
                  border: "1px solid #c7d2fe",
                  color: "#4338ca",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  boxShadow: "0 2px 8px rgba(79, 70, 229, 0.08)",
                }}
              >
                ▶ {ex.label}
              </button>
            ))}
          </div>

          <form
            className="sg-explorer-form"
            onSubmit={handleAnalyze}
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 16,
              padding: 24,
              boxShadow: "0 12px 36px rgba(15, 23, 42, 0.06)",
              display: "flex",
              flexDirection: "column",
              gap: 18,
            }}
          >
            {/* Clean 2-Column Side-by-Side Picker */}
            <div className="sg-picker-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20 }}>
              {/* Left: Major */}
              <div className="sg-picker-card" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                  1. Your Major
                </label>
                <input
                  className="sg-major-input"
                  type="text"
                  value={majorInput}
                  onChange={(e) => applyMajorName(e.target.value)}
                  placeholder="Type any major (e.g. Computer Science)..."
                  style={{
                    width: "100%",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    borderRadius: 9,
                    padding: "10px 12px",
                    fontSize: 13.5,
                    color: "#0f172a",
                  }}
                />
                <p style={{ marginTop: 8, fontSize: 12, color: "#64748b" }}>
                  Enter any major you want to explore (e.g. Computer Science, Accountancy, Data Science, Marketing).
                </p>
                {matchedDbMajor && (
                  <div style={{ marginTop: 10, fontSize: 11.5, color: "#15803d", fontWeight: 600 }}>
                    ✓ {matchedDbMajor.course_count} real courses · {matchedDbMajor.skills.length} skills loaded
                  </div>
                )}
              </div>

              {/* Right: Target Career */}
              <div className="sg-picker-card" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                  2. Target Career
                </label>
                <select
                  value={targetOccupation}
                  onChange={(e) => setTargetOccupation(e.target.value)}
                  style={{
                    width: "100%",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    borderRadius: 9,
                    padding: "10px 12px",
                    color: "#0f172a",
                    fontSize: 13.5,
                  }}
                >
                  {occupations.length === 0 ? (
                    <option value="Data Analyst">Data Analyst</option>
                  ) : (
                    occupations.map((occ) => (
                      <option key={occ.occupation_id} value={occ.occupation}>
                        {occ.occupation} ({occ.industry})
                      </option>
                    ))
                  )}
                </select>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {QUICK_CAREERS.map((role) => {
                    const active = targetOccupation === role;
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setTargetOccupation(role)}
                        style={{
                          padding: "5px 10px",
                          borderRadius: 999,
                          border: active ? "1.5px solid #4f46e5" : "1px solid #e2e8f0",
                          background: active ? "#4f46e5" : "#ffffff",
                          color: active ? "#ffffff" : "#475569",
                          fontWeight: 600,
                          fontSize: 11.5,
                          cursor: "pointer",
                        }}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Target Career Skills Checklist + Custom Skill Input */}
            {occSkills.length > 0 && (
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                    Skills for {targetOccupation} ({occSkills.filter((s) => !excludeLanguage || s.skill_type.toLowerCase() !== "language").length}) — click to check off what you already know
                  </span>
                  <span style={{ fontSize: 11.5, color: "#16a34a", fontWeight: 700 }}>
                    {occSkills.filter((s) => selectedSkills.some((sel) => sel.skill.toLowerCase() === s.canonical_skill.toLowerCase())).length} checked
                  </span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                  {occSkills
                    .filter((s) => !excludeLanguage || s.skill_type.toLowerCase() !== "language")
                    .slice(0, 22)
                    .map((s) => {
                      const known = selectedSkills.some(
                        (sel) => sel.skill.toLowerCase() === s.canonical_skill.toLowerCase()
                      );
                      return (
                        <button
                          key={s.skill_id}
                          type="button"
                          onClick={() => toggleTargetSkill(s.canonical_skill)}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 999,
                            border: known ? "1.5px solid #16a34a" : "1px solid #cbd5e1",
                            background: known ? "#dcfce7" : "#ffffff",
                            color: known ? "#166534" : "#334155",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {known ? "✓ " : "+ "}
                          {s.canonical_skill}
                          {s.required_count > 0 ? "" : " (pref)"}
                        </button>
                      );
                    })}
                  {selectedSkills
                    .filter(
                      (sel) =>
                        !occSkills
                          .filter((s) => !excludeLanguage || s.skill_type.toLowerCase() !== "language")
                          .slice(0, 22)
                          .some((s) => s.canonical_skill.toLowerCase() === sel.skill.toLowerCase())
                    )
                    .map((sel) => (
                      <button
                        key={`custom-${sel.skill}`}
                        type="button"
                        onClick={() => removeSkill(sel.skill)}
                        title="Click to remove"
                        style={{
                          padding: "4px 10px",
                          borderRadius: 999,
                          border: "1.5px solid #4f46e5",
                          background: "#eef2ff",
                          color: "#3730a3",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        ✓ {sel.skill} ×
                      </button>
                    ))}
                </div>
                <div style={{ display: "flex", gap: 8, maxWidth: 440 }}>
                  <input
                    value={newSkillText}
                    onChange={(e) => setNewSkillText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddSkill();
                      }
                    }}
                    placeholder="Have another skill not listed above? Type it here..."
                    style={{
                      flex: 1,
                      background: "#ffffff",
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "7px 10px",
                      color: "#0f172a",
                      font: "inherit",
                      fontSize: 12,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSkill()}
                    style={{
                      background: "#eef2ff",
                      border: "1px solid #c7d2fe",
                      borderRadius: 8,
                      padding: "7px 12px",
                      fontWeight: 600,
                      color: "#3730a3",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    + Add Skill
                  </button>
                </div>
                {skillSuggestions.length > 0 && (
                  <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {skillSuggestions.map((s) => (
                      <button
                        key={s.skill_id}
                        type="button"
                        onClick={() => {
                          handleAddSkill(s.canonical_skill);
                          setNewSkillText("");
                        }}
                        style={{
                          fontSize: 11.5,
                          padding: "4px 9px",
                          borderRadius: 999,
                          background: "#eef2ff",
                          border: "1px solid #c7d2fe",
                          color: "#3730a3",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        + {s.canonical_skill}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Best-Fit Careers for Your Major/Skills */}
            {bestCareers.length > 0 && (
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                  Top 5 Best-Fit Careers for Your Current Skills (out of 53 occupations)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
                  {bestCareers.map((bc) => {
                    const active = targetOccupation === bc.occupation;
                    return (
                      <button
                        key={bc.occupation_id}
                        type="button"
                        onClick={() => setTargetOccupation(bc.occupation)}
                        style={{
                          textAlign: "left",
                          padding: "9px 11px",
                          borderRadius: 9,
                          border: active ? "1.5px solid #4f46e5" : "1px solid #cbd5e1",
                          background: active ? "#eef2ff" : "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                          <strong style={{ fontSize: 12, color: "#0f172a" }}>{bc.occupation}</strong>
                          <span style={{ fontSize: 11.5, fontWeight: 800, color: "#4f46e5" }}>{bc.match_pct}%</span>
                        </div>
                        <div style={{ height: 5, background: "#e2e8f0", borderRadius: 999, marginTop: 6, overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, bc.match_pct)}%`, height: "100%", background: "#4f46e5" }} />
                        </div>
                        <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 4 }}>
                          {bc.matched_skills_count}/{bc.total_required_skills} req skills
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Collapsible Skill Editor */}
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowSkillEditor((v) => !v)}
                  style={{
                    background: "none",
                    border: 0,
                    color: "#4f46e5",
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {showSkillEditor ? "▾ Hide skills editor" : `▸ Customize skills (${selectedSkills.length} auto-loaded from major)`}
                </button>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={excludeLanguage}
                    onChange={(e) => setExcludeLanguage(e.target.checked)}
                  />
                  Exclude spoken Language skills
                </label>
              </div>

              {showSkillEditor && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #f1f5f9" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                    {selectedSkills.map((item) => {
                      const badgeColor =
                        item.proficiency_level === "advanced"
                          ? "#dcfce7"
                          : item.proficiency_level === "intermediate"
                            ? "#e0e7ff"
                            : "#fef3c7";
                      const textColor =
                        item.proficiency_level === "advanced"
                          ? "#166534"
                          : item.proficiency_level === "intermediate"
                            ? "#3730a3"
                            : "#92400e";
                      return (
                        <div
                          key={item.skill}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            background: "#f8fafc",
                            border: "1px solid #cbd5e1",
                            borderRadius: 999,
                            padding: "5px 10px",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => cycleProficiency(item.skill)}
                            style={{
                              background: "none",
                              border: 0,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              color: "#0f172a",
                              font: "inherit",
                              fontWeight: 600,
                            }}
                          >
                            <span>{item.skill}</span>
                            <span
                              style={{
                                fontSize: 10.5,
                                padding: "2px 7px",
                                borderRadius: 999,
                                background: badgeColor,
                                color: textColor,
                              }}
                            >
                              {item.proficiency_level}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSkill(item.skill)}
                            aria-label={`Remove ${item.skill}`}
                            style={{
                              background: "none",
                              border: 0,
                              color: "#94a3b8",
                              cursor: "pointer",
                              fontSize: 14,
                              lineHeight: 1,
                            }}
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ position: "relative", maxWidth: 440 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        value={newSkillText}
                        onChange={(e) => setNewSkillText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddSkill();
                          }
                        }}
                        placeholder="Add any skill from taxonomy (e.g. Docker, Power BI)..."
                        style={{
                          flex: 1,
                          background: "#f8fafc",
                          border: "1px solid #cbd5e1",
                          borderRadius: 8,
                          padding: "9px 12px",
                          color: "#0f172a",
                          font: "inherit",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleAddSkill()}
                        style={{
                          background: "#f1f5f9",
                          border: "1px solid #cbd5e1",
                          borderRadius: 8,
                          padding: "9px 14px",
                          fontWeight: 600,
                          color: "#0f172a",
                          cursor: "pointer",
                        }}
                      >
                        + Add
                      </button>
                    </div>
                    {skillSuggestions.length > 0 && (
                      <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {skillSuggestions.map((s) => (
                          <button
                            key={s.skill_id}
                            type="button"
                            onClick={() => handleAddSkill(s.canonical_skill)}
                            style={{
                              fontSize: 11.5,
                              padding: "4px 9px",
                              borderRadius: 999,
                              background: "#eef2ff",
                              border: "1px solid #c7d2fe",
                              color: "#3730a3",
                              cursor: "pointer",
                            }}
                          >
                            + {s.canonical_skill}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div
                style={{
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#991b1b",
                  padding: 12,
                  borderRadius: 10,
                }}
              >
                {error}
              </div>
            )}

            <div className="sg-analysis-submit-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, paddingTop: 8, borderTop: "1px solid #f1f5f9" }}>
              <span style={{ fontSize: 12, color: "#64748b" }}>
                Exploring <strong>{majorInput || "Custom Profile"}</strong> → <strong>{targetOccupation}</strong>
              </span>
              <button
                type="submit"
                className="sg-submit-cta"
                disabled={loading}
                style={{
                  background: "linear-gradient(135deg, #4f46e5, #6366f1)",
                  color: "#ffffff",
                  padding: "13px 26px",
                  borderRadius: 10,
                  border: 0,
                  fontWeight: 700,
                  fontSize: 14.5,
                  cursor: loading ? "wait" : "pointer",
                  boxShadow: "0 8px 24px rgba(79, 70, 229, 0.28)",
                }}
              >
                {loading
                  ? slowLoading
                    ? "Waking up server & calculating..."
                    : "Calculating Skill Gap..."
                  : "Analyze Skill Gap & Launch Graph →"}
              </button>
            </div>
          </form>

          {/* How It Works Section */}
          <section id="how-it-works" className="sg-how-it-works" style={{ marginTop: 56 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", textAlign: "center", marginBottom: 24 }}>
              How SkillGraph Works
            </h2>
            <div className="sg-how-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
              {[
                [
                  "1. NLP Skill Extraction",
                  "Extracts and normalizes technical skills from real university syllabi and job postings into 230 canonical taxonomy concepts.",
                ],
                [
                  "2. Knowledge Graph Mapping",
                  "Connects occupations, skill categories, required vs. preferred demands, and statistical co-occurrences in an interactive graph.",
                ],
                [
                  "3. Explainable Priority Ranking",
                  "Ranks missing skills using transparent weights and generates 7-part evidence explanations for every recommendation.",
                ],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                    padding: 20,
                  }}
                >
                  <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>{title}</h3>
                  <p style={{ fontSize: 13, color: "#475569", lineHeight: 1.6 }}>{desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Methodology Section */}
          <section
            id="methodology"
            className="sg-methodology"
            style={{
              marginTop: 40,
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 12,
              padding: 24,
            }}
          >
            <h2 style={{ fontSize: 16, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
              Transparent Scoring Methodology
            </h2>
            <p style={{ fontSize: 13, color: "#475569", lineHeight: 1.6 }}>
              Every recommended skill is scored using <code>P(s) = (α·G(s) + β·O(s) + γ·D(s)) / (α + β + γ)</code>, combining target-role gap importance <strong>G(s)</strong>, cross-occupation mobility <strong>O(s)</strong>, and verified curriculum prerequisites <strong>D(s)</strong>—with statistical co-occurrence clearly separated from causal prerequisites.
            </p>
          </section>

          {/* Meet the Team Section */}
          <section id="team" style={{ marginTop: 48 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", textAlign: "center", marginBottom: 8 }}>
              Meet the Team
            </h2>
            <p style={{ fontSize: 13, color: "#64748b", textAlign: "center", marginBottom: 22 }}>
              Built collaboratively for explainable career skill intelligence
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18 }}>
              {[
                {
                  initials: "VK",
                  name: "Viraksak Koy",
                  handle: "@viraksak",
                  role: "Data Science & NLP Research",
                  gradient: "linear-gradient(135deg, #4f46e5, #7c3aed)",
                  bio: "Designed the NLP skill extraction & negation pipeline, Knowledge Graph schema, human annotation & taxonomy validation, curriculum ingestion, statistical evaluation, and backend gap engine.",
                  url: "https://github.com/viraksak",
                },
                {
                  initials: "CV",
                  name: "Chheangdaravichea",
                  handle: "@Chheangdaravichea",
                  role: "Recommendation & Product Research",
                  gradient: "linear-gradient(135deg, #0d9488, #2563eb)",
                  bio: "Led the Next.js frontend architecture, human annotation validation, skill extraction evaluation pipeline, and PostgreSQL/UI product integration.",
                  url: "https://github.com/viraksak/SkillGraph",
                },
              ].map((member) => (
                <div
                  key={member.name}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 14,
                    padding: 22,
                    display: "flex",
                    gap: 16,
                    alignItems: "flex-start",
                    boxShadow: "0 4px 16px rgba(15, 23, 42, 0.04)",
                  }}
                >
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 12,
                      background: member.gradient,
                      color: "#ffffff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 800,
                      fontSize: 16,
                      flex: "none",
                    }}
                  >
                    {member.initials}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15.5, color: "#0f172a" }}>{member.name}</strong>
                      <a
                        href={member.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: 11.5, fontWeight: 600, color: "#4f46e5", textDecoration: "none" }}
                      >
                        {member.handle} ↗
                      </a>
                    </div>
                    <div
                      style={{
                        display: "inline-block",
                        marginTop: 4,
                        fontSize: 11,
                        fontWeight: 700,
                        color: "#4338ca",
                        background: "#eef2ff",
                        padding: "2px 8px",
                        borderRadius: 999,
                      }}
                    >
                      {member.role}
                    </div>
                    <p style={{ fontSize: 12.5, color: "#475569", lineHeight: 1.55, marginTop: 8 }}>
                      {member.bio}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer style={{ borderTop: "1px solid #e2e8f0", padding: "22px 24px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
          SkillGraph · Explainable Career Skill Intelligence Platform
        </footer>
      </div>
    );
  }

  /* ---------------- REAL JOB MARKET INSIGHTS VIEW ---------------- */
  if (viewMode === "insights") {
    const skillFreq = new Map<string, number>();
    const countryFreq = new Map<string, number>();
    const seniorityFreq = new Map<string, number>();

    for (const job of allRealJobs) {
      for (const sk of job.extracted_skills) {
        skillFreq.set(sk, (skillFreq.get(sk) ?? 0) + 1);
      }
      if (job.country) {
        countryFreq.set(job.country, (countryFreq.get(job.country) ?? 0) + 1);
      }
      if (job.seniority_level) {
        seniorityFreq.set(job.seniority_level, (seniorityFreq.get(job.seniority_level) ?? 0) + 1);
      }
    }

    const topSkills = Array.from(skillFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
    const maxSkillCount = topSkills[0]?.[1] ?? 1;
    const topCountries = Array.from(countryFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    return (
      <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a", paddingBottom: 64 }}>
        <nav
          style={{
            position: "sticky",
            top: 0,
            zIndex: 40,
            background: "rgba(255,255,255,0.94)",
            backdropFilter: "blur(10px)",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <div
            style={{
              maxWidth: 1080,
              margin: "0 auto",
              padding: "12px 20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img src="/logo.svg" alt="SkillGraph logo" width={30} height={30} style={{ borderRadius: 7 }} />
              <div>
                <strong style={{ fontSize: 15 }}>Real Job Market Insights</strong>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>
                  Live analysis of {allRealJobs.length} real public job postings
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                role="group"
                aria-label="View mode"
                style={{
                  display: "inline-flex",
                  background: "#f1f5f9",
                  padding: 3,
                  borderRadius: 9,
                  border: "1px solid #e2e8f0",
                }}
              >
                <button type="button" onClick={() => setViewMode("graph")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  🕸 Graph
                </button>
                <button type="button" onClick={() => setViewMode("roadmap")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  🗺 Roadmap
                </button>
                <button type="button" onClick={() => { setCompareCareerA(targetOccupation); setViewMode("compare"); }} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  ⚖ Compare
                </button>
                <button type="button" onClick={() => setViewMode("insights")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "#ffffff", color: "#4f46e5", fontWeight: 700, fontSize: 12, boxShadow: "0 1px 4px rgba(15,23,42,0.08)", cursor: "pointer" }}>
                  📊 Insights
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowExplorer(true)}
                className="sg-panel"
                style={{ padding: "7px 12px", fontSize: 12, fontWeight: 600, color: "#4f46e5", cursor: "pointer" }}
              >
                ← Back to Explorer
              </button>
            </div>
          </div>
        </nav>

        <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 20px", display: "flex", flexDirection: "column", gap: 20 }}>
          {insightsLoading ? (
            <p style={{ color: "#64748b", textAlign: "center", padding: 32 }}>Loading real job market dataset...</p>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <div className="sg-panel" style={{ padding: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>REAL POSTINGS</div>
                  <div style={{ fontSize: 26, fontWeight: 800, color: "#4f46e5", marginTop: 4 }}>{allRealJobs.length}</div>
                </div>
                <div className="sg-panel" style={{ padding: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>UNIQUE SKILLS FOUND</div>
                  <div style={{ fontSize: 26, fontWeight: 800, color: "#0f172a", marginTop: 4 }}>{skillFreq.size}</div>
                </div>
                <div className="sg-panel" style={{ padding: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>COUNTRIES</div>
                  <div style={{ fontSize: 26, fontWeight: 800, color: "#0d9488", marginTop: 4 }}>{countryFreq.size}</div>
                </div>
                <div className="sg-panel" style={{ padding: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>#1 DEMANDED SKILL</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "#db2777", marginTop: 8 }}>{topSkills[0]?.[0] ?? "—"}</div>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
                <section className="sg-panel" style={{ padding: 18 }}>
                  <h2 style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>Top 12 Most Demanded Skills (Real Postings)</h2>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {topSkills.map(([name, count]) => (
                      <div key={name}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                          <span style={{ fontWeight: 600 }}>{name}</span>
                          <span style={{ color: "#64748b" }}>{count} postings</span>
                        </div>
                        <div style={{ height: 7, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                          <div style={{ width: `${Math.round((count / maxSkillCount) * 100)}%`, height: "100%", background: "#4f46e5" }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="sg-panel" style={{ padding: 18 }}>
                  <h2 style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>Hiring Locations & Seniority</h2>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
                    {topCountries.map(([country, cnt]) => (
                      <span key={country} style={{ fontSize: 12, padding: "5px 10px", borderRadius: 999, background: "#eef2ff", color: "#3730a3", fontWeight: 600 }}>
                        {country} ({cnt})
                      </span>
                    ))}
                  </div>
                  <h3 style={{ fontSize: 12.5, fontWeight: 700, color: "#64748b", marginBottom: 8 }}>Seniority Distribution</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {Array.from(seniorityFreq.entries()).map(([lvl, cnt]) => (
                      <span key={lvl} style={{ fontSize: 12, padding: "5px 10px", borderRadius: 999, background: "#f1f5f9", color: "#0f172a", fontWeight: 600 }}>
                        {lvl}: {cnt}
                      </span>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}
        </main>
      </div>
    );
  }

  /* ---------------- 2-CAREER PIVOT COMPARISON VIEW ---------------- */
  if (viewMode === "compare") {
    const knownLower = new Set(parsedKnownNames.map((s) => s.trim().toLowerCase()));
    const mapA = new Map(compareSkillsA.map((s) => [s.canonical_skill, s]));
    const mapB = new Map(compareSkillsB.map((s) => [s.canonical_skill, s]));
    const shared = compareSkillsA.filter((s) => mapB.has(s.canonical_skill));
    const onlyA = compareSkillsA.filter((s) => !mapB.has(s.canonical_skill));
    const onlyB = compareSkillsB.filter((s) => !mapA.has(s.canonical_skill));

    const readyCountA = compareSkillsA.filter((s) => knownLower.has(s.canonical_skill.toLowerCase())).length;
    const readyCountB = compareSkillsB.filter((s) => knownLower.has(s.canonical_skill.toLowerCase())).length;
    const pctA = compareSkillsA.length ? Math.round((readyCountA / compareSkillsA.length) * 100) : 0;
    const pctB = compareSkillsB.length ? Math.round((readyCountB / compareSkillsB.length) * 100) : 0;

    return (
      <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a", paddingBottom: 64 }}>
        <nav
          style={{
            position: "sticky",
            top: 0,
            zIndex: 40,
            background: "rgba(255,255,255,0.94)",
            backdropFilter: "blur(10px)",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <div
            style={{
              maxWidth: 1080,
              margin: "0 auto",
              padding: "12px 20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img src="/logo.svg" alt="SkillGraph logo" width={30} height={30} style={{ borderRadius: 7 }} />
              <div>
                <strong style={{ fontSize: 15 }}>2-Career Pivot Comparison</strong>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>
                  Compare shared core skills vs. extra skills needed to pivot
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                role="group"
                aria-label="View mode"
                style={{
                  display: "inline-flex",
                  background: "#f1f5f9",
                  padding: 3,
                  borderRadius: 9,
                  border: "1px solid #e2e8f0",
                }}
              >
                <button type="button" onClick={() => setViewMode("graph")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  🕸 Graph
                </button>
                <button type="button" onClick={() => setViewMode("roadmap")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  🗺 Roadmap
                </button>
                <button type="button" onClick={() => setViewMode("compare")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "#ffffff", color: "#4f46e5", fontWeight: 700, fontSize: 12, boxShadow: "0 1px 4px rgba(15,23,42,0.08)", cursor: "pointer" }}>
                  ⚖ Compare
                </button>
                <button type="button" onClick={() => setViewMode("insights")} style={{ padding: "6px 11px", borderRadius: 7, border: 0, background: "transparent", color: "#475569", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  📊 Insights
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowExplorer(true)}
                className="sg-panel"
                style={{ padding: "7px 12px", fontSize: 12, fontWeight: 600, color: "#4f46e5", cursor: "pointer" }}
              >
                ← Back to Explorer
              </button>
            </div>
          </div>
        </nav>

        <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 20px" }}>
          <div className="sg-panel" style={{ padding: 20, marginBottom: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
            <div>
              <label style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>
                CAREER A
              </label>
              <select
                value={compareCareerA}
                onChange={(e) => setCompareCareerA(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#ffffff", font: "inherit", fontWeight: 600 }}
              >
                {occupations.map((o) => (
                  <option key={o.occupation_id} value={o.occupation}>{o.occupation} ({o.industry})</option>
                ))}
              </select>
              <div style={{ marginTop: 8, fontSize: 12.5, color: "#334155" }}>
                <strong>{pctA}%</strong> skill match ({readyCountA}/{compareSkillsA.length} skills)
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>
                CAREER B (PIVOT TARGET)
              </label>
              <select
                value={compareCareerB}
                onChange={(e) => setCompareCareerB(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#ffffff", font: "inherit", fontWeight: 600 }}
              >
                {occupations.map((o) => (
                  <option key={o.occupation_id} value={o.occupation}>{o.occupation} ({o.industry})</option>
                ))}
              </select>
              <div style={{ marginTop: 8, fontSize: 12.5, color: "#334155" }}>
                <strong>{pctB}%</strong> skill match ({readyCountB}/{compareSkillsB.length} skills)
              </div>
            </div>
          </div>

          {compareLoading ? (
            <p style={{ color: "#64748b", textAlign: "center", padding: 24 }}>Loading occupation skill demands...</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
              <section className="sg-panel" style={{ padding: 18 }}>
                <h3 style={{ fontSize: 14, fontWeight: 800, color: "#4f46e5", marginBottom: 10 }}>
                  Shared Core Skills ({shared.length})
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {shared.map((s) => {
                    const has = knownLower.has(s.canonical_skill.toLowerCase());
                    return (
                      <span
                        key={s.skill_id}
                        style={{
                          fontSize: 11.5,
                          padding: "4px 9px",
                          borderRadius: 999,
                          background: has ? "#dcfce7" : "#eef2ff",
                          color: has ? "#166534" : "#3730a3",
                          fontWeight: 600,
                        }}
                      >
                        {has ? "✓ " : ""}{s.canonical_skill}
                      </span>
                    );
                  })}
                </div>
              </section>

              <section className="sg-panel" style={{ padding: 18 }}>
                <h3 style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 10 }}>
                  Only in {compareCareerA} ({onlyA.length})
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {onlyA.map((s) => {
                    const has = knownLower.has(s.canonical_skill.toLowerCase());
                    return (
                      <span
                        key={s.skill_id}
                        style={{
                          fontSize: 11.5,
                          padding: "4px 9px",
                          borderRadius: 999,
                          background: has ? "#dcfce7" : "#f1f5f9",
                          color: has ? "#166534" : "#334155",
                          fontWeight: 600,
                        }}
                      >
                        {has ? "✓ " : ""}{s.canonical_skill}
                      </span>
                    );
                  })}
                </div>
              </section>

              <section className="sg-panel" style={{ padding: 18 }}>
                <h3 style={{ fontSize: 14, fontWeight: 800, color: "#db2777", marginBottom: 10 }}>
                  Extra Skills for {compareCareerB} ({onlyB.length})
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {onlyB.map((s) => {
                    const has = knownLower.has(s.canonical_skill.toLowerCase());
                    return (
                      <span
                        key={s.skill_id}
                        style={{
                          fontSize: 11.5,
                          padding: "4px 9px",
                          borderRadius: 999,
                          background: has ? "#dcfce7" : "#fdf2f8",
                          color: has ? "#166534" : "#9d174d",
                          fontWeight: 600,
                        }}
                      >
                        {has ? "✓ " : ""}{s.canonical_skill}
                      </span>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* Real-World Job Postings Comparison */}
          {!compareLoading && (
            <section style={{ marginTop: 24 }}>
              <h2 style={{ fontSize: 16, fontWeight: 800, color: "#0f172a", marginBottom: 12 }}>
                Real Public Job Postings Check (100-Posting Pilot)
              </h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
                {[
                  { title: compareCareerA, jobs: realJobsA },
                  { title: compareCareerB, jobs: realJobsB },
                ].map((col) => (
                  <div key={col.title} className="sg-panel" style={{ padding: 18 }}>
                    <h3 style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 10 }}>
                      {col.title} — {col.jobs.length} real posting{col.jobs.length === 1 ? "" : "s"}
                    </h3>
                    {col.jobs.length === 0 ? (
                      <p style={{ fontSize: 12, color: "#64748b" }}>
                        No exact match in the 100-posting real pilot for this title (try Software Developer, Machine Learning Engineer, Data Scientist, Data Engineer, or Cybersecurity Analyst).
                      </p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {col.jobs.slice(0, 4).map((job) => (
                          <div
                            key={job.job_id}
                            style={{
                              background: "#f8fafc",
                              border: "1px solid #e2e8f0",
                              borderRadius: 9,
                              padding: "10px 12px",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                              <div>
                                <strong style={{ fontSize: 13, color: "#0f172a" }}>{job.job_title}</strong>
                                <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                                  {job.company_name || "Public Listing"} · {job.location || job.country}
                                </div>
                              </div>
                              {job.source_url && (
                                <a
                                  href={job.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ fontSize: 11, fontWeight: 700, color: "#4f46e5", textDecoration: "none", whiteSpace: "nowrap" }}
                                >
                                  View Post ↗
                                </a>
                              )}
                            </div>
                            {job.extracted_skills.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
                                {job.extracted_skills.slice(0, 8).map((sk) => {
                                  const has = knownLower.has(sk.toLowerCase());
                                  return (
                                    <span
                                      key={sk}
                                      style={{
                                        fontSize: 10.5,
                                        padding: "2px 7px",
                                        borderRadius: 999,
                                        background: has ? "#dcfce7" : "#ffffff",
                                        border: has ? "1px solid #86efac" : "1px solid #cbd5e1",
                                        color: has ? "#166534" : "#334155",
                                        fontWeight: 600,
                                      }}
                                    >
                                      {has ? "✓ " : ""}{sk}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>
    );
  }

  /* ---------------- ROADMAP.SH-STYLE TREE VIEW ---------------- */
  if (viewMode === "roadmap") {
    const pct = liveReadiness?.weightedPct ?? 0;
    const reqPct = liveReadiness?.reqPct ?? 0;
    const radius = 34;
    const circ = 2 * Math.PI * radius;
    const offset = circ - (pct / 100) * circ;
    const ringColor = pct >= 70 ? "#16a34a" : pct >= 40 ? "#4f46e5" : "#d97706";

    return (
      <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a", paddingBottom: 64 }}>
        <nav
          style={{
            position: "sticky",
            top: 0,
            zIndex: 40,
            background: "rgba(255,255,255,0.94)",
            backdropFilter: "blur(10px)",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <div
            style={{
              maxWidth: 1040,
              margin: "0 auto",
              padding: "12px 20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img src="/logo.svg" alt="SkillGraph logo" width={30} height={30} style={{ borderRadius: 7 }} />
              <div>
                <strong style={{ fontSize: 15 }}>SkillGraph Roadmap</strong>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>
                  {majorInput ? `${majorInput} → ` : ""}{targetOccupation}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                role="group"
                aria-label="View mode"
                style={{
                  display: "inline-flex",
                  background: "#f1f5f9",
                  padding: 3,
                  borderRadius: 9,
                  border: "1px solid #e2e8f0",
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode("graph")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: 0,
                    background: "transparent",
                    color: "#475569",
                    fontWeight: 600,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  🕸 Graph View
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("roadmap")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: 0,
                    background: "#ffffff",
                    color: "#4f46e5",
                    fontWeight: 700,
                    fontSize: 12,
                    boxShadow: "0 1px 4px rgba(15,23,42,0.08)",
                    cursor: "pointer",
                  }}
                >
                  🗺 Roadmap View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompareCareerA(targetOccupation);
                    setViewMode("compare");
                  }}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: 0,
                    background: "transparent",
                    color: "#475569",
                    fontWeight: 600,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  ⚖ Compare
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("insights")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: 0,
                    background: "transparent",
                    color: "#475569",
                    fontWeight: 600,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  📊 Insights
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowExplorer(true)}
                className="sg-panel"
                style={{ padding: "7px 12px", fontSize: 12, fontWeight: 600, color: "#4f46e5", cursor: "pointer" }}
              >
                ← Back to Explorer
              </button>
            </div>
          </div>
        </nav>

        <main style={{ maxWidth: 880, margin: "0 auto", padding: "28px 20px" }}>
          {result && (
            <div
              className="sg-panel"
              style={{
                padding: 20,
                marginBottom: 28,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 18,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <svg width="82" height="82" viewBox="0 0 82 82" style={{ flex: "none" }}>
                  <circle cx="41" cy="41" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="7" />
                  <circle
                    cx="41"
                    cy="41"
                    r={radius}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    transform="rotate(-90 41 41)"
                    style={{ transition: "stroke-dashoffset 0.5s ease" }}
                  />
                  <text x="41" y="39" textAnchor="middle" dominantBaseline="middle" fontSize="16" fontWeight="800" fill="#0f172a">
                    {pct}%
                  </text>
                  <text x="41" y="53" textAnchor="middle" fontSize="9" fontWeight="600" fill="#64748b">
                    READY
                  </text>
                </svg>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>
                    {targetOccupation} Learning Roadmap
                  </h2>
                  <p style={{ fontSize: 13, color: "#334155", marginTop: 4, lineHeight: 1.5 }}>
                    From <strong>{majorInput || "your profile"}</strong> (<strong>{selectedSkills.length} skills learned</strong>), you&apos;re <strong>{pct}% ready</strong> for <strong>{targetOccupation}</strong> — follow this <strong>{result.learning_path.stages?.length || 3}-step path</strong> to close your remaining <strong>{liveReadiness?.missingReq ?? result.coverage_metrics.missing_required_count} core gaps</strong>.
                  </p>
                  <p style={{ fontSize: 11.5, color: "#64748b", marginTop: 3 }}>
                    Click any skill status badge to mark <strong>In Progress</strong> or <strong>Done ✓</strong> and watch your readiness update live.
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", gap: 16, fontSize: 12.5 }}>
                <div><strong style={{ color: "#0f172a" }}>{reqPct}%</strong> <span style={{ color: "#64748b" }}>Required</span></div>
                <div><strong style={{ color: "#16a34a" }}>{liveReadiness?.doneCount ?? 0}</strong> <span style={{ color: "#64748b" }}>Done</span></div>
                <div><strong style={{ color: "#d97706" }}>{liveReadiness?.learningCount ?? 0}</strong> <span style={{ color: "#64748b" }}>In Progress</span></div>
                <div><strong style={{ color: "#db2777" }}>{liveReadiness?.missingReq ?? 0}</strong> <span style={{ color: "#64748b" }}>Remaining Req</span></div>
              </div>
            </div>
          )}

          {/* Vertical Roadmap Tree */}
          {result?.learning_path.stages && (
            <div style={{ position: "relative", paddingLeft: 28, display: "flex", flexDirection: "column", gap: 24 }}>
              <div
                style={{
                  position: "absolute",
                  left: 11,
                  top: 12,
                  bottom: 12,
                  width: 3,
                  background: "linear-gradient(180deg, #4f46e5, #0d9488, #16a34a)",
                  borderRadius: 999,
                }}
              />
              {result.learning_path.stages.map((st, idx) => (
                <section key={st.stage} style={{ position: "relative" }}>
                  <div
                    style={{
                      position: "absolute",
                      left: -25,
                      top: 14,
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      background: "#4f46e5",
                      border: "3px solid #eef2ff",
                    }}
                  />
                  <div className="sg-panel" style={{ padding: 18 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                      <h3 style={{ fontSize: 15, fontWeight: 800, color: "#0f172a" }}>
                        Step {idx + 1} · {st.stage.replace(/^Stage \d+:\s*/, "")}
                      </h3>
                      <span style={{ fontSize: 11.5, color: "#64748b", fontWeight: 600 }}>
                        {st.skills.length} skill{st.skills.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {st.skills.map((sk) => {
                        const rec = result.priority_recommendations.find((r) => r.skill_id === sk.skill_id);
                        const progress = getSkillProgress(sk.canonical_skill);
                        const demandPct = rec?.explanation.supporting_evidence
                          ? `${(rec.explanation.supporting_evidence.demand_share * 100).toFixed(0)}% of jobs`
                          : "";
                        const statusStyle =
                          progress === "done"
                            ? { bg: "#dcfce7", fg: "#166534", label: "✓ Done" }
                            : progress === "learning"
                              ? { bg: "#fef3c7", fg: "#92400e", label: "◐ In Progress" }
                              : { bg: "#f1f5f9", fg: "#475569", label: "☐ To Learn" };
                        const tierBg =
                          sk.priority_tier === "Critical"
                            ? "#fce7f3"
                            : sk.priority_tier === "High"
                              ? "#eef2ff"
                              : "#f1f5f9";
                        const tierFg =
                          sk.priority_tier === "Critical"
                            ? "#9d174d"
                            : sk.priority_tier === "High"
                              ? "#3730a3"
                              : "#475569";

                        return (
                          <div
                            key={sk.skill_id}
                            style={{
                              border: progress === "done" ? "1px solid #86efac" : "1px solid #e2e8f0",
                              background: progress === "done" ? "#f0fdf4" : "#ffffff",
                              borderRadius: 10,
                              padding: "12px 14px",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  onClick={() => cycleSkillProgress(sk.canonical_skill)}
                                  style={{
                                    padding: "4px 10px",
                                    borderRadius: 999,
                                    border: 0,
                                    background: statusStyle.bg,
                                    color: statusStyle.fg,
                                    fontWeight: 700,
                                    fontSize: 11.5,
                                    cursor: "pointer",
                                  }}
                                >
                                  {statusStyle.label}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setProofSkillName(sk.canonical_skill)}
                                  style={{
                                    background: "none",
                                    border: 0,
                                    padding: 0,
                                    cursor: "pointer",
                                    fontSize: 14,
                                    fontWeight: 700,
                                    color: "#0f172a",
                                    textDecoration: "underline",
                                    textDecorationColor: "#c7d2fe",
                                  }}
                                >
                                  {sk.canonical_skill}
                                </button>
                                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: tierBg, color: tierFg }}>
                                  {sk.priority_tier}
                                </span>
                                {demandPct && (
                                  <span style={{ fontSize: 11.5, color: "#64748b" }}>{demandPct}</span>
                                )}
                              </div>
                              {rec && (
                                <span style={{ fontSize: 12, fontWeight: 700, color: "#4f46e5" }}>
                                  P(s) {rec.priority_score.toFixed(3)}
                                </span>
                              )}
                            </div>
                            {rec && (
                              <p style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
                                {rec.explanation.why_identified} {rec.explanation.multi_occupation_relevance}
                              </p>
                            )}
                            {(skillToCoursesMap[sk.canonical_skill.toLowerCase()]?.length ?? 0) > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 }}>
                                {skillToCoursesMap[sk.canonical_skill.toLowerCase()].map((c) => (
                                  <span
                                    key={c.course_code}
                                    style={{
                                      fontSize: 10.5,
                                      padding: "2px 8px",
                                      borderRadius: 999,
                                      background: "#f0fdf4",
                                      border: "1px solid #bbf7d0",
                                      color: "#166534",
                                      fontWeight: 600,
                                    }}
                                  >
                                    🎓 {c.course_code}: {c.course_title}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}
        </main>
        {proofDrawer}
      </div>
    );
  }

  /* ---------------- FULL-SCREEN LIGHT ANIMATED GRAPH + HUD ---------------- */
  return (
    <div className="sg-graph-shell" style={{ position: "relative", width: "100vw", height: "100vh", overflow: "hidden" }}>
      <SkillGraphCanvas
        occupationName={targetOccupation}
        skills={occSkills}
        recommendations={result?.priority_recommendations ?? EMPTY_RECOMMENDATIONS}
        knownSkillNames={parsedKnownNames}
        filterMode={filterMode}
        selectedCluster={selectedCluster}
        searchQuery={searchQuery}
        focusSkillName={focusSkillName}
        replayKey={replayKey}
        onSelectNode={setSelectedNode}
        onClustersComputed={handleClustersComputed}
      />

      {/* Top-left header */}
      <header className="sg-graph-header">
        <div className="sg-panel sg-graph-header-title" style={{ padding: "8px 14px" }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: "#0f172a" }}>SkillGraph</h1>
          <div style={{ color: "var(--mute)", fontSize: 11.5 }}>
            {majorInput ? `${majorInput} → ` : ""}
            {targetOccupation} · {occSkills.length} skills
          </div>
        </div>
        <button
          type="button"
          className="sg-panel sg-graph-back-button"
          onClick={() => {
            setMobileGraphPanel(null);
            setShowExplorer(true);
          }}
          style={{
            padding: "9px 13px",
            fontSize: 12,
            fontWeight: 600,
            color: "#4f46e5",
            cursor: "pointer",
          }}
        >
          ← Back to Explorer
        </button>
        <div
          className="sg-panel"
          role="group"
          aria-label="View mode"
          style={{ padding: 3, display: "inline-flex", gap: 2 }}
        >
          <button
            type="button"
            onClick={() => setViewMode("graph")}
            style={{
              padding: "6px 10px",
              borderRadius: 7,
              border: 0,
              background: "#eef2ff",
              color: "#4f46e5",
              fontWeight: 700,
              fontSize: 11.5,
              cursor: "pointer",
            }}
          >
            🕸 Graph
          </button>
          <button
            type="button"
            onClick={() => setViewMode("roadmap")}
            style={{
              padding: "6px 10px",
              borderRadius: 7,
              border: 0,
              background: "transparent",
              color: "#475569",
              fontWeight: 600,
              fontSize: 11.5,
              cursor: "pointer",
            }}
          >
            🗺 Roadmap
          </button>
          <button
            type="button"
            onClick={() => {
              setCompareCareerA(targetOccupation);
              setViewMode("compare");
            }}
            style={{
              padding: "6px 10px",
              borderRadius: 7,
              border: 0,
              background: "transparent",
              color: "#475569",
              fontWeight: 600,
              fontSize: 11.5,
              cursor: "pointer",
            }}
          >
            ⚖ Compare
          </button>
          <button
            type="button"
            onClick={() => setViewMode("insights")}
            style={{
              padding: "6px 10px",
              borderRadius: 7,
              border: 0,
              background: "transparent",
              color: "#475569",
              fontWeight: 600,
              fontSize: 11.5,
              cursor: "pointer",
            }}
          >
            📊 Insights
          </button>
        </div>
      </header>

      {/* Top-right search */}
      <input
        type="search"
        className="sg-panel sg-graph-search"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={handleSearchKeyDown}
        placeholder="Search skills… (Enter to focus)"
        aria-label="Search skills"
        style={{
          position: "fixed",
          right: 14,
          top: 14,
          width: 250,
          padding: "9px 12px",
          borderRadius: 10,
          color: "var(--text)",
          font: "inherit",
          zIndex: 25,
        }}
      />

      <div className="sg-graph-mobile-toolbar" role="group" aria-label="Graph panels">
        <button
          type="button"
          aria-controls="sg-graph-left-hud"
          aria-expanded={mobileGraphPanel === "filters"}
          onClick={() => setMobileGraphPanel((panel) => (panel === "filters" ? null : "filters"))}
        >
          Filters
        </button>
        <button
          type="button"
          aria-controls="sg-graph-right-hud"
          aria-expanded={mobileGraphPanel === "insights"}
          onClick={() => setMobileGraphPanel((panel) => (panel === "insights" ? null : "insights"))}
        >
          Insights
        </button>
      </div>

      {/* Left HUD column */}
      <div
        id="sg-graph-left-hud"
        className={`sg-scroll sg-graph-left-hud${mobileGraphPanel === "filters" ? " sg-is-open" : ""}`}
        style={{
          position: "fixed",
          left: 14,
          top: 78,
          width: 204,
          maxHeight: "calc(100% - 100px)",
          overflow: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          zIndex: 20,
        }}
      >
        <div className="sg-panel">
          <h2 className="sg-heading">Filter</h2>
          {FILTER_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              className="sg-row"
              aria-pressed={filterMode === mode}
              onClick={() => setFilterMode(mode)}
            >
              <span>{mode}</span>
              <span style={{ marginLeft: "auto", color: "var(--mute)", fontVariantNumeric: "tabular-nums" }}>
                {mode === "All"
                  ? occSkills.length
                  : mode === "Required"
                    ? occSkills.filter((s) => s.required_count > 0).length
                    : mode === "Preferred"
                      ? occSkills.filter((s) => s.required_count === 0).length
                      : ""}
              </span>
            </button>
          ))}
        </div>

        {result && (
          <div className="sg-panel">
            <h2 className="sg-heading">Career Readiness</h2>
            {(() => {
              const pct = liveReadiness?.weightedPct ?? Math.round(result.coverage_metrics.overall_weighted_coverage * 100);
              const reqPct = liveReadiness?.reqPct ?? Math.round(result.coverage_metrics.required_skill_coverage * 100);
              const possessed = liveReadiness?.possessed ?? result.coverage_metrics.possessed_count;
              const missingReq = liveReadiness?.missingReq ?? result.coverage_metrics.missing_required_count;
              const radius = 34;
              const circ = 2 * Math.PI * radius;
              const offset = circ - (pct / 100) * circ;
              const ringColor = pct >= 70 ? "#16a34a" : pct >= 40 ? "#4f46e5" : "#d97706";
              return (
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <svg width="82" height="82" viewBox="0 0 82 82" style={{ flex: "none" }}>
                    <circle
                      cx="41"
                      cy="41"
                      r={radius}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="7"
                    />
                    <circle
                      cx="41"
                      cy="41"
                      r={radius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={circ}
                      strokeDashoffset={offset}
                      transform="rotate(-90 41 41)"
                      style={{ transition: "stroke-dashoffset 0.6s ease" }}
                    />
                    <text
                      x="41"
                      y="39"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize="16"
                      fontWeight="800"
                      fill="#0f172a"
                    >
                      {pct}%
                    </text>
                    <text
                      x="41"
                      y="53"
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="600"
                      fill="#64748b"
                    >
                      READY
                    </text>
                  </svg>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                    <div>
                      <strong style={{ color: "#0f172a" }}>{reqPct}%</strong>{" "}
                      <span style={{ color: "var(--mute)" }}>required</span>
                    </div>
                    <div>
                      <strong style={{ color: "#16a34a" }}>{possessed}</strong>{" "}
                      <span style={{ color: "var(--mute)" }}>possessed</span>
                    </div>
                    <div>
                      <strong style={{ color: "#db2777" }}>{missingReq}</strong>{" "}
                      <span style={{ color: "var(--mute)" }}>missing req</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        <div className="sg-panel">
          <h2 className="sg-heading">Clusters</h2>
          {clusters.map((c) => (
            <button
              key={c.name}
              type="button"
              className="sg-row"
              aria-pressed={selectedCluster === c.name}
              onClick={() =>
                setSelectedCluster((prev) => (prev === c.name ? null : c.name))
              }
            >
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "50%",
                  background: c.color,
                  flex: "none",
                }}
              />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.name}
              </span>
              <span style={{ marginLeft: "auto", color: "var(--mute)" }}>{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Right HUD column */}
      <div
        id="sg-graph-right-hud"
        className={`sg-scroll sg-graph-right-hud${mobileGraphPanel === "insights" ? " sg-is-open" : ""}`}
        style={{
          position: "fixed",
          right: 14,
          top: 62,
          width: 344,
          maxHeight: "calc(100% - 194px)",
          overflow: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          zIndex: 20,
        }}
      >
        <div className="sg-panel">
          <h2 className="sg-heading">Legend</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11.5 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <i style={{ width: 9, height: 9, borderRadius: "50%", background: "#16a34a" }} /> Possessed
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <i style={{ width: 9, height: 9, borderRadius: "50%", background: "#d97706" }} /> Partial
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <i style={{ width: 9, height: 9, borderRadius: "50%", background: "#db2777" }} /> Missing Req
            </span>
          </div>
        </div>

        {result && result.learning_path.stages && result.learning_path.stages.length > 0 && (
          <div className="sg-panel" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 className="sg-heading">3-Step Learning Roadmap</h2>
            {result.learning_path.stages.map((st, idx) => (
              <div
                key={st.stage}
                style={{
                  background: "#f8fafc",
                  border: "1px solid var(--line)",
                  borderRadius: 9,
                  padding: "8px 10px",
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: "#4f46e5", marginBottom: 5 }}>
                  Step {idx + 1} · {st.stage.replace(/^Stage \d+:\s*/, "")}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {st.skills.map((sk) => {
                    const prog = getSkillProgress(sk.canonical_skill);
                    const pillBg = prog === "done" ? "#dcfce7" : prog === "learning" ? "#fef3c7" : "#ffffff";
                    const pillBorder = prog === "done" ? "#86efac" : prog === "learning" ? "#fcd34d" : "#cbd5e1";
                    const prefix = prog === "done" ? "✓ " : prog === "learning" ? "◐ " : "";
                    return (
                      <button
                        key={sk.skill_id}
                        type="button"
                        title="Click to focus on graph; double-click to toggle Done/In Progress"
                        onClick={() => setFocusSkillName(sk.canonical_skill)}
                        onDoubleClick={() => cycleSkillProgress(sk.canonical_skill)}
                        style={{
                          fontSize: 11,
                          padding: "3px 8px",
                          borderRadius: 999,
                          background: pillBg,
                          border: `1px solid ${pillBorder}`,
                          color: "#0f172a",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {prefix}{sk.canonical_skill}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {result && (
          <div className="sg-panel" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 className="sg-heading">
              Priority Recommendations ({result.priority_recommendations.length})
            </h2>
            <p style={{ fontSize: 11, color: "var(--mute)" }}>
              {result.learning_path.limitation_notice}
            </p>
            {result.priority_recommendations.map((rec) => {
              const isOpen = expandedRecId === rec.skill_id;
              return (
                <div
                  key={rec.skill_id}
                  style={{
                    background: "#f8fafc",
                    border: "1px solid var(--line)",
                    borderRadius: 9,
                    padding: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedRecId(isOpen ? null : rec.skill_id);
                      setFocusSkillName(rec.canonical_skill);
                    }}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                      background: "none",
                      border: 0,
                      color: "#0f172a",
                      cursor: "pointer",
                      textAlign: "left",
                      fontWeight: 700,
                    }}
                  >
                    <span>
                      #{rec.rank} {rec.canonical_skill}
                    </span>
                    <span style={{ color: "#4f46e5", fontVariantNumeric: "tabular-nums" }}>
                      P(s) {rec.priority_score.toFixed(3)}
                    </span>
                  </button>
                  <div style={{ fontSize: 11, color: "var(--mute)", marginTop: 3 }}>
                    {rec.priority_tier} · {rec.requirement_type} · {rec.learning_stage}
                  </div>
                  {isOpen && (
                    <div style={{ marginTop: 8, fontSize: 11.5, color: "#334155", display: "flex", flexDirection: "column", gap: 4 }}>
                      <p>{rec.explanation.why_identified}</p>
                      <p style={{ color: "var(--mute)" }}>{rec.explanation.student_profile_status}</p>
                      <p style={{ color: "var(--mute)" }}>{rec.explanation.multi_occupation_relevance}</p>
                      <p style={{ color: "#475569", fontWeight: 600 }}>
                        G={rec.explanation.priority_calculation.components.G_gap_importance.toFixed(3)} · O={rec.explanation.priority_calculation.components.O_external_opportunity.toFixed(3)} · {rec.explanation.priority_calculation.components.D_status}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Center-top Journey Story Banner (when no node is selected) */}
      {!selectedNode && result && liveReadiness && (
        <div
          className="sg-panel"
          style={{
            position: "fixed",
            left: "50%",
            top: 66,
            transform: "translateX(-50%)",
            maxWidth: "min(560px, calc(100% - 28px))",
            padding: "9px 14px",
            fontSize: 12,
            color: "#334155",
            textAlign: "center",
            zIndex: 18,
          }}
        >
          From <strong>{majorInput || "your profile"}</strong> (<strong>{selectedSkills.length} skills learned</strong>), you&apos;re{" "}
          <strong style={{ color: "#4f46e5" }}>{liveReadiness.weightedPct}% ready</strong> for <strong>{targetOccupation}</strong> —{" "}
          <strong>{liveReadiness.missingReq} core gaps</strong> left in your 3-step path.
        </div>
      )}

      {/* Center-top floating node detail card */}
      {selectedNode && (
        <div
          className="sg-panel"
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            top: 68,
            transform: "translateX(-50%)",
            width: "min(360px, calc(100% - 28px))",
            zIndex: 30,
          }}
        >
          <button
            type="button"
            onClick={() => setSelectedNode(null)}
            aria-label="Close detail"
            style={{
              float: "right",
              color: "var(--mute)",
              padding: "0 4px",
              fontSize: 16,
              background: "none",
              border: 0,
              cursor: "pointer",
            }}
          >
            ×
          </button>
          <b style={{ fontSize: 14, color: selectedNode.color }}>{selectedNode.name}</b>
          <p style={{ marginTop: 6, color: "var(--mute)" }}>
            Category: <em style={{ fontStyle: "normal", color: "var(--text)" }}>{selectedNode.category}</em> · Type:{" "}
            <em style={{ fontStyle: "normal", color: "var(--text)" }}>{selectedNode.requirementType}</em>
          </p>
          {selectedNode.demandShare !== undefined && (
            <p style={{ marginTop: 4, color: "var(--mute)" }}>
              Demand: <em style={{ fontStyle: "normal", color: "var(--text)" }}>
                {(selectedNode.demandShare * 100).toFixed(1)}%
              </em> ({selectedNode.jobCount}/{selectedNode.totalPostings} postings) · Status:{" "}
              <em style={{ fontStyle: "normal", color: "var(--text)" }}>{selectedNode.status}</em>
            </p>
          )}
          {selectedRec && (
            <p style={{ marginTop: 6, color: "#334155", fontSize: 11.5 }}>
              {selectedRec.explanation.why_identified}
            </p>
          )}
          {selectedNode.level === 1 && (
            <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => cycleSkillProgress(selectedNode.name)}
                style={{
                  padding: "5px 11px",
                  borderRadius: 999,
                  border: 0,
                  background:
                    getSkillProgress(selectedNode.name) === "done"
                      ? "#dcfce7"
                      : getSkillProgress(selectedNode.name) === "learning"
                        ? "#fef3c7"
                        : "#eef2ff",
                  color:
                    getSkillProgress(selectedNode.name) === "done"
                      ? "#166534"
                      : getSkillProgress(selectedNode.name) === "learning"
                        ? "#92400e"
                        : "#3730a3",
                  fontWeight: 700,
                  fontSize: 11.5,
                  cursor: "pointer",
                }}
              >
                {getSkillProgress(selectedNode.name) === "done"
                  ? "✓ Done (click to reset)"
                  : getSkillProgress(selectedNode.name) === "learning"
                    ? "◐ In Progress (click for Done)"
                    : "☐ Mark as In Progress / Done"}
              </button>
              <button
                type="button"
                onClick={() => setProofSkillName(selectedNode.name)}
                style={{
                  padding: "5px 11px",
                  borderRadius: 999,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#4f46e5",
                  fontWeight: 700,
                  fontSize: 11.5,
                  cursor: "pointer",
                }}
              >
                Job-Market Proof →
              </button>
            </div>
          )}
        </div>
      )}

      {proofDrawer}
    </div>
  );
}
