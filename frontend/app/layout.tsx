import type { Metadata } from "next";
import React from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "SkillGraph — Explainable Career Skill Gap & Knowledge Graph",
  description:
    "Interactive Knowledge Graph, Career Skill Gap Analysis, Priority Scoring, and 7-Part Explainable Learning Paths.",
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
