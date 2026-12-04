"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  analyzeSkillGap,
  fetchMajors,
  fetchOccupations,
  fetchOccupationSkills,
  fetchSkills,
  MajorSummary,
  OccupationSkillItem,
  OccupationSummary,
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

  const [filterMode, setFilterMode] = useState<GraphFilterMode>("All");
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [clusters, setClusters] = useState<
    Array<{ name: string; color: string; count: number }>
  >([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [focusSkillName, setFocusSkillName] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeInfo | null>(null);
  const [expandedRecId, setExpandedRecId] = useState<string | null>(null);

  useEffect(() => {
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
    const match = occupations.find((o) => o.occupation === targetOccupation);
    const idOrName = match?.occupation_id || targetOccupation;
    if (!idOrName) return;
    fetchOccupationSkills(idOrName)
      .then((res) => {
        setOccSkills(res.all_skills);
        setSelectedCluster(null);
        setSelectedNode(null);
      })
      .catch(() => {});
  }, [targetOccupation, occupations]);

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
    const trimmed = (skillToAdd ?? newSkillText).trim();
    if (!trimmed) return;
    if (!selectedSkills.some((s) => s.skill.toLowerCase() === trimmed.toLowerCase())) {
      setSelectedSkills((prev) => [
        ...prev,
        { skill: trimmed, proficiency_level: "intermediate" },
      ]);
    }
    if (!skillToAdd) setNewSkillText("");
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

  const parsedKnownNames = useMemo(
    () => selectedSkills.map((s) => s.skill),
    [selectedSkills]
  );

  const handleClustersComputed = useCallback(
    (c: Array<{ name: string; color: string; count: number }>) => {
      setClusters(c);
    },
    []
  );

  async function runAnalysisWith(career: string, skillsToUse: SkillItem[]) {
    setError(null);
    setLoading(true);
    try {
      const data = await analyzeSkillGap({
        student_id: studentId,
        target_occupation: career,
        skills: skillsToUse,
        exclude_skill_types: excludeLanguage ? ["Language"] : [],
        top_k: 10,
      });
      setResult(data);
      if (data.priority_recommendations.length > 0) {
        setExpandedRecId(data.priority_recommendations[0].skill_id);
      }
      setShowExplorer(false);
      setReplayKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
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
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  background: "linear-gradient(135deg, #4f46e5, #7c3aed)",
                  color: "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 13,
                }}
              >
                SG
              </span>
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
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {popularMajors.map((name) => {
                    const active = majorInput.trim().toLowerCase() === name.toLowerCase();
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => applyMajorName(name)}
                        style={{
                          padding: "5px 10px",
                          borderRadius: 999,
                          border: active ? "1.5px solid #4f46e5" : "1px solid #e2e8f0",
                          background: active ? "#eef2ff" : "#ffffff",
                          color: active ? "#3730a3" : "#475569",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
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
                  ? "Calculating Skill Gap..."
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
        </main>

        <footer style={{ borderTop: "1px solid #e2e8f0", padding: "22px 24px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
          SkillGraph · Explainable Career Skill Intelligence Platform
        </footer>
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
              const pct = Math.round(result.coverage_metrics.overall_weighted_coverage * 100);
              const reqPct = Math.round(result.coverage_metrics.required_skill_coverage * 100);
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
                      <strong style={{ color: "#16a34a" }}>{result.coverage_metrics.possessed_count}</strong>{" "}
                      <span style={{ color: "var(--mute)" }}>possessed</span>
                    </div>
                    <div>
                      <strong style={{ color: "#db2777" }}>{result.coverage_metrics.missing_required_count}</strong>{" "}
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
                  {st.skills.map((sk) => (
                    <button
                      key={sk.skill_id}
                      type="button"
                      onClick={() => setFocusSkillName(sk.canonical_skill)}
                      style={{
                        fontSize: 11,
                        padding: "3px 8px",
                        borderRadius: 999,
                        background: "#ffffff",
                        border: "1px solid #cbd5e1",
                        color: "#0f172a",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {sk.canonical_skill}
                    </button>
                  ))}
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
        </div>
      )}
    </div>
  );
}
