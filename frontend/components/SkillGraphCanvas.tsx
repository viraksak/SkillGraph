"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { OccupationSkillItem, SkillRecommendationItem } from "../lib/api";

export const CLUSTER_PALETTE = [
  "#2563eb",
  "#16a34a",
  "#0d9488",
  "#7c3aed",
  "#d97706",
  "#db2777",
  "#475569",
];

export type GraphFilterMode = "All" | "Required" | "Preferred" | "Missing" | "Possessed";

export interface GraphNodeInfo {
  id: string;
  name: string;
  level: 0 | 1;
  category: string;
  color: string;
  requirementType: "occupation" | "category" | "required" | "preferred";
  status: "target" | "category" | "possessed" | "partial" | "missing" | "unrecorded";
  demandShare?: number;
  jobCount?: number;
  totalPostings?: number;
  priorityScore?: number;
  priorityTier?: string;
  skillId?: string;
  skillType?: string;
  learningStage?: string;
}

interface InternalNode extends GraphNodeInfo {
  x: number;
  y: number;
  r: number;
  t: number;
  ph: number;
  px: number;
  py: number;
  p: number;
  a: number;
  from: InternalNode | null;
  near: Set<InternalNode>;
  skillCount?: number;
}

interface InternalEdge {
  a: InternalNode;
  b: InternalNode;
  kind: "contains" | "builds" | "related";
  bend: number;
  ph: number;
}

interface SkillGraphCanvasProps {
  occupationName: string;
  skills: OccupationSkillItem[];
  recommendations: SkillRecommendationItem[];
  knownSkillNames: string[];
  filterMode: GraphFilterMode;
  selectedCluster: string | null;
  searchQuery: string;
  focusSkillName: string | null;
  replayKey?: number;
  onSelectNode: (node: GraphNodeInfo | null) => void;
  onClustersComputed: (clusters: Array<{ name: string; color: string; count: number }>) => void;
}

export default function SkillGraphCanvas({
  occupationName,
  skills,
  recommendations,
  knownSkillNames,
  filterMode,
  selectedCluster,
  searchQuery,
  focusSkillName,
  replayKey = 0,
  onSelectNode,
  onClustersComputed,
}: SkillGraphCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniRef = useRef<HTMLCanvasElement | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [paused, setPaused] = useState(false);

  const controlsRef = useRef<{
    replay: () => void;
    fit: () => void;
    zoomBy: (f: number) => void;
    focusByName: (name: string) => void;
  } | null>(null);

  const filterRef = useRef({ filterMode, selectedCluster, searchQuery, paused });
  useEffect(() => {
    filterRef.current = { filterMode, selectedCluster, searchQuery, paused };
  }, [filterMode, selectedCluster, searchQuery, paused]);

  const { nodesData, edgesData, clusterSummary } = useMemo(() => {
    const recBySkill = new Map<string, SkillRecommendationItem>();
    for (const r of recommendations) {
      recBySkill.set(r.canonical_skill.toLowerCase(), r);
    }
    const knownSet = new Set(knownSkillNames.map((s) => s.trim().toLowerCase()).filter(Boolean));

    const byCat = new Map<string, OccupationSkillItem[]>();
    for (const sk of skills) {
      const cat = sk.skill_category || "General";
      const arr = byCat.get(cat) ?? [];
      arr.push(sk);
      byCat.set(cat, arr);
    }

    const categories = Array.from(byCat.entries()).sort((a, b) => b[1].length - a[1].length);
    const nodes: InternalNode[] = [];
    const edges: InternalEdge[] = [];
    const byName = new Map<string, InternalNode>();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    const addNode = (partial: Omit<InternalNode, "ph" | "px" | "py" | "p" | "a" | "near">): InternalNode => {
      const n: InternalNode = {
        ...partial,
        ph: rnd() * 6.28,
        px: partial.x,
        py: partial.y,
        p: 0,
        a: 1,
        near: new Set(),
      };
      nodes.push(n);
      byName.set(n.name.toLowerCase(), n);
      return n;
    };

    const addEdge = (a: InternalNode, b: InternalNode, kind: InternalEdge["kind"]) => {
      edges.push({ a, b, kind, bend: (rnd() - 0.5) * 0.26, ph: rnd() });
      a.near.add(b);
      b.near.add(a);
    };

    const centerX = 600;
    const centerY = 420;
    const occHub = addNode({
      id: "OCC_HUB",
      name: occupationName || "Target Occupation",
      level: 0,
      category: occupationName || "Occupation",
      color: "#7c3aed",
      requirementType: "occupation",
      status: "target",
      x: centerX,
      y: centerY,
      r: 46,
      t: 0.1,
      from: null,
      skillCount: skills.length,
    });

    const catCount = Math.max(1, categories.length);
    const ringRadius = catCount > 5 ? 255 : 220;
    const clustersOut: Array<{ name: string; color: string; count: number }> = [];

    categories.forEach(([catName, catSkills], ci) => {
      const color = CLUSTER_PALETTE[ci % CLUSTER_PALETTE.length];
      clustersOut.push({ name: catName, color, count: catSkills.length });
      const baseAngle = (-Math.PI / 2) + (2 * Math.PI * ci) / catCount;
      const cx = centerX + Math.cos(baseAngle) * ringRadius;
      const cy = centerY + Math.sin(baseAngle) * ringRadius;
      const t0 = 0.25 + ci * 0.25;

      const catHub = addNode({
        id: `CAT_${ci}`,
        name: catName,
        level: 0,
        category: catName,
        color,
        requirementType: "category",
        status: "category",
        x: cx,
        y: cy,
        r: 30,
        t: t0,
        from: occHub,
        skillCount: catSkills.length,
      });
      addEdge(occHub, catHub, "contains");

      const n = catSkills.length;
      const spread = Math.min(Math.PI * 1.15, Math.max(0.7, n * 0.36));
      catSkills.forEach((sk, si) => {
        const offset = n > 1 ? ((si / (n - 1)) - 0.5) * spread : 0;
        const ang = baseAngle + offset;
        const dist = 96 + (si % 2 ? 26 : 0);
        const rec = recBySkill.get(sk.canonical_skill.toLowerCase());
        const isKnown = knownSet.has(sk.canonical_skill.toLowerCase());
        const isReq = sk.required_count > 0;

        let status: InternalNode["status"] = "unrecorded";
        if (rec) {
          status = rec.profile_status === "partially_demonstrated" ? "partial" : "missing";
        } else if (isKnown) {
          status = "possessed";
        }

        const nodeColor =
          status === "possessed"
            ? "#16a34a"
            : status === "partial"
              ? "#d97706"
              : status === "missing" && isReq
                ? "#db2777"
                : color;

        const skNode = addNode({
          id: sk.skill_id,
          name: sk.canonical_skill,
          level: 1,
          category: catName,
          color: nodeColor,
          requirementType: isReq ? "required" : "preferred",
          status,
          demandShare: sk.demand_share,
          jobCount: sk.job_count,
          totalPostings: sk.occupation_total_postings,
          priorityScore: rec?.priority_score,
          priorityTier: rec?.priority_tier,
          skillId: sk.skill_id,
          skillType: sk.skill_type,
          learningStage: rec?.learning_stage,
          x: cx + Math.cos(ang) * dist,
          y: cy + Math.sin(ang) * dist,
          r: isReq ? 15 : 12,
          t: t0 + 0.18 + si * 0.06,
          from: catHub,
        });
        addEdge(catHub, skNode, isReq ? "builds" : "contains");
      });
    });

    // Add statistical co-occurrence edges from recommendations
    const seenPairs = new Set<string>();
    for (const rec of recommendations) {
      const a = byName.get(rec.canonical_skill.toLowerCase());
      if (!a) continue;
      for (const co of rec.explanation.supporting_evidence?.co_occurring_skills ?? []) {
        const b = byName.get(co.canonical_skill.toLowerCase());
        if (!b || a === b) continue;
        const key = [a.id, b.id].sort().join("|");
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        addEdge(a, b, "related");
      }
    }

    return { nodesData: nodes, edgesData: edges, clusterSummary: clustersOut };
  }, [occupationName, skills, recommendations, knownSkillNames]);

  const lastClusterKeyRef = useRef<string>("");
  useEffect(() => {
    const key = clusterSummary.map((c) => `${c.name}:${c.count}`).join("|");
    if (key !== lastClusterKeyRef.current) {
      lastClusterKeyRef.current = key;
      onClustersComputed(clusterSummary);
    }
  }, [clusterSummary, onClustersComputed]);

  useEffect(() => {
    const cv = canvasRef.current;
    const mini = miniRef.current;
    if (!cv || !mini) return;
    const ctx = cv.getContext("2d");
    const mx = mini.getContext("2d");
    if (!ctx || !mx) return;

    const nodes = nodesData;
    const edges = edgesData;
    const glows: Record<string, HTMLCanvasElement> = {};
    let seed = 19;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const stars = Array.from({ length: 140 }, () => [rnd(), rnd(), rnd() * 1.2 + 0.3, rnd() * 6.28]);

    let W = window.innerWidth;
    let H = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cam = { x: 600, y: 420, k: 1 };
    let goal = { ...cam };
    let clock = 0;
    let drift = 0;
    let hover: InternalNode | null = null;
    let sel: InternalNode | null = null;
    let last = performance.now();
    let rafId = 0;
    let mm = { k: 1, ox: 0, oy: 0 };

    const bounds = () => {
      if (nodes.length === 0) return { x0: 0, x1: 1200, y0: 0, y1: 800 };
      const xs = nodes.map((n) => n.x);
      const ys = nodes.map((n) => n.y);
      return {
        x0: Math.min(...xs) - 70,
        x1: Math.max(...xs) + 70,
        y0: Math.min(...ys) - 55,
        y1: Math.max(...ys) + 55,
      };
    };

    const fit = (now = false) => {
      const b = bounds();
      const wide = W > 1024;
      const tablet = W > 768;
      const l = wide ? 210 : tablet ? 184 : 16;
      const r = wide ? 360 : tablet ? 290 : 16;
      const t = tablet ? 70 : 158;
      const bt = tablet ? 70 : 118;
      const k = Math.max(0.25, Math.min(1.6, Math.min((W - l - r) / (b.x1 - b.x0), (H - t - bt) / (b.y1 - b.y0))));
      goal = {
        k,
        x: (b.x0 + b.x1) / 2 - (l - r) / 2 / k,
        y: (b.y0 + b.y1) / 2 - (t - bt) / 2 / k,
      };
      if (now) cam = { ...goal };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = W * dpr;
      cv.height = H * dpr;
      mini.width = 168 * dpr;
      mini.height = 112 * dpr;
      fit(true);
    };
    resize();
    window.addEventListener("resize", resize);

    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const back = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
    const ease = (t: number) => 1 - (1 - t) ** 3;
    const qp = (a: number, c: number, b: number, t: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t * t * b;

    const getGlow = (color: string) => {
      if (glows[color]) return glows[color];
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, color + "66");
      r.addColorStop(0.4, color + "22");
      r.addColorStop(1, color + "00");
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
      glows[color] = c;
      return c;
    };

    const matchesFilter = (n: InternalNode) => {
      const { filterMode: fm, selectedCluster: sc, searchQuery: sq } = filterRef.current;
      if (sc && n.id !== "OCC_HUB" && n.category !== sc) return false;
      if (sq && !n.name.toLowerCase().includes(sq.toLowerCase())) return false;
      if (fm === "All" || n.level === 0) return true;
      if (fm === "Required") return n.requirementType === "required";
      if (fm === "Preferred") return n.requirementType === "preferred";
      if (fm === "Missing") return n.status === "missing" || n.status === "partial" || n.status === "unrecorded";
      if (fm === "Possessed") return n.status === "possessed";
      return true;
    };

    const targetAlpha = (n: InternalNode) => {
      const f = hover || sel;
      if (f) return n === f || f.near.has(n) ? 1 : 0.12;
      return matchesFilter(n) ? 1 : 0.14;
    };

    const world = (x: number, y: number): [number, number] => [
      (x - W / 2) / cam.k + cam.x,
      (y - H / 2) / cam.k + cam.y,
    ];

    const hit = (x: number, y: number) => {
      const [wx, wy] = world(x, y);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n.p > 0.2 && Math.hypot(n.px - wx, n.py - wy) < Math.max(n.r, 12 / cam.k)) return n;
      }
      return null;
    };

    const zoomBy = (f: number, x = W / 2, y = H / 2) => {
      const [wx, wy] = world(x, y);
      const k = Math.max(0.25, Math.min(3.5, cam.k * f));
      goal = { k, x: wx - (x - W / 2) / k, y: wy - (y - H / 2) / k };
      cam = { ...goal };
    };

    controlsRef.current = {
      replay: () => {
        clock = 0;
        setPaused(false);
      },
      fit: () => fit(false),
      zoomBy: (f: number) => zoomBy(f),
      focusByName: (name: string) => {
        const found = nodes.find((n) => n.name.toLowerCase() === name.toLowerCase());
        if (found) {
          sel = found;
          goal = { k: Math.max(cam.k, 1.35), x: found.x, y: found.y };
          onSelectNode(found);
        }
      },
    };

    let dragging = false;
    let moved = false;
    let dragPointerId: number | null = null;
    let pinchDistance = 0;
    const activePointers = new Map<number, { x: number; y: number }>();
    let dx0 = 0;
    let dy0 = 0;

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cv.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size > 1) {
        dragging = false;
        moved = true;
        const [first, second] = Array.from(activePointers.values());
        pinchDistance = Math.hypot(second.x - first.x, second.y - first.y);
        return;
      }
      dragging = true;
      moved = false;
      dragPointerId = e.pointerId;
      dx0 = e.clientX;
      dy0 = e.clientY;
      cv.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (activePointers.size > 1) {
        const [first, second] = Array.from(activePointers.values());
        const nextDistance = Math.hypot(second.x - first.x, second.y - first.y);
        if (pinchDistance > 0 && nextDistance > 0) {
          zoomBy(
            nextDistance / pinchDistance,
            (first.x + second.x) / 2,
            (first.y + second.y) / 2
          );
        }
        pinchDistance = nextDistance;
        moved = true;
        dragging = false;
        return;
      }
      if (dragging && dragPointerId === e.pointerId) {
        const dx = e.clientX - dx0;
        const dy = e.clientY - dy0;
        if (Math.hypot(dx, dy) > 3) moved = true;
        cam.x -= dx / cam.k;
        cam.y -= dy / cam.k;
        goal.x = cam.x;
        goal.y = cam.y;
        dx0 = e.clientX;
        dy0 = e.clientY;
      } else {
        hover = hit(e.clientX, e.clientY);
        cv.style.cursor = hover ? "pointer" : "grab";
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!moved && dragging && dragPointerId === e.pointerId) {
        const picked = hit(e.clientX, e.clientY);
        sel = picked;
        onSelectNode(picked);
      }
      activePointers.delete(e.pointerId);
      dragging = false;
      dragPointerId = null;
      pinchDistance = 0;
      cv.style.cursor = hover ? "pointer" : "grab";
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY);
    };
    let miniDragging = false;
    const updateFromMiniPointer = (e: PointerEvent) => {
      const rect = mini.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 168;
      const y = ((e.clientY - rect.top) / rect.height) * 112;
      const mx0 = (x - mm.ox) / mm.k;
      const my0 = (y - mm.oy) / mm.k;
      goal.x = mx0;
      goal.y = my0;
    };
    const onMiniPointerDown = (e: PointerEvent) => {
      miniDragging = true;
      mini.setPointerCapture(e.pointerId);
      updateFromMiniPointer(e);
    };
    const onMiniPointerMove = (e: PointerEvent) => {
      if (miniDragging) updateFromMiniPointer(e);
    };
    const onMiniPointerUp = () => {
      miniDragging = false;
    };

    cv.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    cv.addEventListener("wheel", onWheel, { passive: false });
    mini.addEventListener("pointerdown", onMiniPointerDown);
    mini.addEventListener("pointermove", onMiniPointerMove);
    mini.addEventListener("pointerup", onMiniPointerUp);
    mini.addEventListener("pointercancel", onMiniPointerUp);

    const draw = (dt: number) => {
      const s = 1 - Math.exp(-dt * 10);
      cam.x += (goal.x - cam.x) * s;
      cam.y += (goal.y - cam.y) * s;
      cam.k += (goal.k - cam.k) * s;

      for (const n of nodes) {
        const p = clamp((clock - n.t) / 0.65);
        n.p = p;
        const amp = n.level ? 3 : 1.8;
        let x = n.x + Math.sin(drift * 0.7 + n.ph) * amp;
        let y = n.y + Math.cos(drift * 0.55 + n.ph * 1.3) * amp;
        if (n.from && p < 1) {
          const e = back(p);
          x = n.from.px + (x - n.from.px) * e;
          y = n.from.py + (y - n.from.py) * e;
        }
        n.px = x;
        n.py = y;
        n.a += (targetAlpha(n) - n.a) * s;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#cbd5e1";
      for (const [sx, sy, sr, sph] of stars) {
        ctx.globalAlpha = 0.35 + 0.18 * Math.sin(drift + sph);
        ctx.beginPath();
        ctx.arc(sx * W, sy * H, sr, 0, 7);
        ctx.fill();
      }

      ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * (W / 2 - cam.x * cam.k), dpr * (H / 2 - cam.y * cam.k));
      ctx.globalCompositeOperation = "source-over";

      for (const n of nodes) {
        if (!n.p) continue;
        const R = n.r * (n.level ? 2.1 : 2.9) * (1 + (n.level ? 0 : 0.05 * Math.sin(drift * 2 + n.ph)));
        ctx.globalAlpha = n.a * n.p * (n.level ? 0.28 : 0.45);
        ctx.drawImage(getGlow(n.color), n.px - R, n.py - R, R * 2, R * 2);
      }

      const f = hover || sel;
      for (const e of edges) {
        const { a, b, kind } = e;
        const cross = kind !== "contains";
        const grow = ease(clamp((clock - Math.max(a.t, b.t) - (cross ? 0.18 : 0)) / 0.75));
        if (!grow) continue;
        const hot = f && (a === f || b === f);
        const al = f ? (hot ? 1 : 0.08) : Math.min(a.a, b.a);
        const dx = b.px - a.px;
        const dy = b.py - a.py;
        const cx = (a.px + b.px) / 2 - dy * e.bend;
        const cy = (a.py + b.py) / 2 + dx * e.bend;

        const g = ctx.createLinearGradient(a.px, a.py, b.px, b.py);
        g.addColorStop(0, a.color);
        g.addColorStop(1, b.color);
        ctx.strokeStyle = g;
        ctx.lineWidth = hot ? 2.1 : kind === "builds" ? 1.4 : 1.0;
        ctx.globalAlpha = al * (hot ? 0.95 : kind === "builds" ? 0.65 : 0.35);
        ctx.setLineDash(kind === "related" ? [5, 5] : []);
        ctx.lineDashOffset = -drift * 12;

        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.quadraticCurveTo(a.px + (cx - a.px) * grow, a.py + (cy - a.py) * grow, qp(a.px, cx, b.px, grow), qp(a.py, cy, b.py, grow));
        ctx.stroke();

        if (grow < 1 || (kind === "related" && !hot)) continue;
        const count = kind === "builds" ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const u = (drift * (kind === "builds" ? 0.28 : 0.18) + e.ph + i / count) % 1;
          for (let j = 0; j < 4; j++) {
            const v = u - j * 0.018;
            if (v < 0) break;
            ctx.globalAlpha = al * (1 - j / 4) * Math.sin(u * Math.PI);
            ctx.fillStyle = b.color;
            ctx.beginPath();
            ctx.arc(qp(a.px, cx, b.px, v), qp(a.py, cy, b.py, v), (kind === "builds" ? 2.4 : 1.6) * (1 - j * 0.15), 0, 7);
            ctx.fill();
          }
        }
      }

      ctx.setLineDash([]);
      ctx.globalCompositeOperation = "source-over";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (const n of nodes) {
        if (!n.p) continue;
        const r = Math.max(0, n.r * back(n.p) * (n === hover ? 1.18 : 1));
        ctx.globalAlpha = n.a;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(n.px, n.py, r, 0, 7);
        ctx.fill();
        ctx.fillStyle = n.color + (n.level ? "1a" : "18");
        ctx.fill();
        ctx.strokeStyle = n.color;
        ctx.lineWidth = n.level ? 1.6 : 2.2;
        ctx.stroke();

        if (n.level === 0) {
          ctx.lineWidth = 1.2;
          for (let i = 0; i < 2; i++) {
            const s0 = drift * (i ? -0.5 : 0.8) + n.ph;
            ctx.globalAlpha = n.a * 0.55;
            ctx.beginPath();
            ctx.arc(n.px, n.py, r + 5 + i * 5, s0, s0 + (i ? 1.4 : 2.4));
            ctx.stroke();
          }
          const pulse = (drift * 0.35 + n.ph) % 1;
          ctx.globalAlpha = n.a * (1 - pulse) * 0.3;
          ctx.beginPath();
          ctx.arc(n.px, n.py, r + pulse * 30, 0, 7);
          ctx.stroke();

          ctx.globalAlpha = n.a * n.p;
          ctx.fillStyle = "#0f172a";
          ctx.font = `700 ${n.r > 40 ? 13 : 10.5}px Inter, system-ui, sans-serif`;
          const label = n.name.length > 20 ? n.name.slice(0, 18) + "…" : n.name;
          ctx.fillText(label, n.px, n.py - 4);
          ctx.fillStyle = "#475569";
          ctx.font = "10px Inter, system-ui, sans-serif";
          ctx.fillText(`${n.skillCount ?? 0} skills`, n.px, n.py + 9);
        } else {
          ctx.fillStyle = n.color;
          ctx.beginPath();
          ctx.arc(n.px, n.py, 3.5, 0, 7);
          ctx.fill();
          ctx.font = "600 10.5px Inter, system-ui, sans-serif";
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "rgba(248,250,252,.94)";
          ctx.globalAlpha = n.a * n.p;
          ctx.strokeText(n.name, n.px, n.py + r + 10);
          ctx.fillStyle = "#0f172a";
          ctx.fillText(n.name, n.px, n.py + r + 10);
        }
      }

      // Minimap
      const b = bounds();
      const mk = Math.min(160 / (b.x1 - b.x0), 104 / (b.y1 - b.y0));
      mm = { k: mk, ox: 84 - ((b.x0 + b.x1) / 2) * mk, oy: 56 - ((b.y0 + b.y1) / 2) * mk };
      mx.setTransform(dpr, 0, 0, dpr, 0, 0);
      mx.clearRect(0, 0, 168, 112);
      for (const n of nodes) {
        if (!n.p) continue;
        mx.globalAlpha = n.a;
        mx.fillStyle = n.color;
        mx.beginPath();
        mx.arc(n.px * mk + mm.ox, n.py * mk + mm.oy, Math.max(1.2, n.r * mk), 0, 7);
        mx.fill();
      }
      mx.globalAlpha = 0.7;
      mx.strokeStyle = "#8b93aa";
      mx.strokeRect(
        (cam.x - W / 2 / cam.k) * mk + mm.ox,
        (cam.y - H / 2 / cam.k) * mk + mm.oy,
        (W / cam.k) * mk,
        (H / cam.k) * mk
      );

      setZoomPct(Math.round(cam.k * 100));
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!filterRef.current.paused) {
        clock += dt;
        drift += dt;
      }
      draw(dt);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      cv.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      cv.removeEventListener("wheel", onWheel);
      mini.removeEventListener("pointerdown", onMiniPointerDown);
      mini.removeEventListener("pointermove", onMiniPointerMove);
      mini.removeEventListener("pointerup", onMiniPointerUp);
      mini.removeEventListener("pointercancel", onMiniPointerUp);
    };
  }, [nodesData, edgesData, onSelectNode]);

  useEffect(() => {
    if (focusSkillName) {
      controlsRef.current?.focusByName(focusSkillName);
    }
  }, [focusSkillName]);

  useEffect(() => {
    if (replayKey > 0) {
      controlsRef.current?.fit();
      controlsRef.current?.replay();
    }
  }, [replayKey]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label="Animated Knowledge Graph of occupation and skill gaps"
        style={{ position: "fixed", inset: 0, width: "100%", height: "100%", touchAction: "none" }}
      />
      <div
       className="sg-graph-controls"
      >
        <div className="sg-panel" style={{ padding: 4, display: "flex", alignItems: "center", gap: 2 }}>
          <button
            type="button"
            onClick={() => controlsRef.current?.replay()}
            style={{ padding: "6px 11px", borderRadius: 6, background: "none", border: 0, color: "inherit", cursor: "pointer" }}
          >
            ↻ Replay
          </button>
          <button
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused((p) => !p)}
            style={{ padding: "6px 11px", borderRadius: 6, background: paused ? "#eef2ff" : "none", color: paused ? "#3730a3" : "inherit", border: 0, cursor: "pointer" }}
          >
            {paused ? "▶ Play" : "❚❚ Pause"}
          </button>
        </div>
        <div className="sg-panel" style={{ padding: 4, display: "flex", alignItems: "center", gap: 2 }}>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => controlsRef.current?.zoomBy(0.82)}
            style={{ padding: "6px 11px", borderRadius: 6, background: "none", border: 0, color: "inherit", cursor: "pointer" }}
          >
            −
          </button>
          <span style={{ minWidth: 46, textAlign: "center", color: "var(--mute)", fontVariantNumeric: "tabular-nums" }}>
            {zoomPct}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => controlsRef.current?.zoomBy(1.22)}
            style={{ padding: "6px 11px", borderRadius: 6, background: "none", border: 0, color: "inherit", cursor: "pointer" }}
          >
            +
          </button>
          <button
            type="button"
            onClick={() => controlsRef.current?.fit()}
            style={{ padding: "6px 11px", borderRadius: 6, background: "none", border: 0, color: "inherit", cursor: "pointer" }}
          >
            Fit
          </button>
        </div>
      </div>
      <canvas
        ref={miniRef}
        className="sg-panel sg-minimap"
         aria-label="Minimap"
      />
    </>
  );
}
