import type { Metadata } from "next";
import React from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "SkillGraph",
  description:
    "Explainable Career Skill Gap Analysis, Interactive Knowledge Graph, and Personalized Learning Roadmaps.",
  keywords: [
    "SkillGraph",
    "skill gap analysis",
    "career roadmap",
    "knowledge graph",
    "learning path",
    "university major to career",
  ],
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "SkillGraph — Explainable Career Skill Intelligence",
    description:
      "Connect your university major and skills to target careers with an interactive Knowledge Graph and step-by-step learning roadmap.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "SkillGraph",
    description:
      "Explainable Career Skill Gap Analysis, Knowledge Graph, and Learning Roadmaps.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
