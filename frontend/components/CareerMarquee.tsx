import type { CSSProperties } from "react";

const CAREER_ROLES = [
  "Data Analyst",
  "Business Intelligence Analyst",
  "Data Scientist",
  "Data Engineer",
  "Machine Learning Engineer",
  "AI Researcher",
  "Backend Engineer",
];

interface CareerMarqueeProps {
  /** CSS duration for one complete pass (for example, "35s"). */
  duration?: string;
}

export default function CareerMarquee({ duration = "35s" }: CareerMarqueeProps) {
  const animationStyle = {
    "--career-marquee-duration": duration,
  } as CSSProperties;

  return (
    <section className="career-marquee" aria-label="Explore career paths">
      <h2 className="career-marquee__heading">
        Explore career paths
      </h2>

      <div className="career-marquee__viewport">
        <div className="career-marquee__track" style={animationStyle}>
          <ul className="career-marquee__group" aria-label="Career roles">
            {CAREER_ROLES.map((role) => (
              <li className="career-marquee__role" key={role}>
                <span className="career-marquee__dot" aria-hidden="true" />
                {role}
              </li>
            ))}
          </ul>

          <ul className="career-marquee__group" aria-hidden="true">
            {CAREER_ROLES.map((role) => (
              <li className="career-marquee__role" key={role}>
                <span className="career-marquee__dot" aria-hidden="true" />
                {role}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
