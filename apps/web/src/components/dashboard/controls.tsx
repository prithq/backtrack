"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { route } from "@/lib/navigation";

export function Greeting({ name }: { name?: string }) {
  const [greeting, setGreeting] = useState("Welcome back");
  useEffect(() => {
    function update() {
      const hour = new Date().getHours();
      setGreeting(
        hour < 12
          ? "Good morning"
          : hour < 18
            ? "Good afternoon"
            : "Good evening"
      );
    }
    update();
    const timer = setInterval(update, 60000);
    return () => clearInterval(timer);
  }, []);
  return (
    <h1>
      {greeting}
      {name && ", " + name}.
    </h1>
  );
}

export function ProjectPicker({
  slug,
  selected,
  projects
}: {
  slug: string;
  selected: string;
  projects: { id: string; fullName: string }[];
}) {
  const router = useRouter();
  return (
    <select
      aria-label="Filter dashboard by repository"
      className="min-w-0 max-w-full rounded-sm border border-rule bg-paper px-3 py-2 text-xs"
      value={selected}
      onChange={(event) => {
        const project = event.target.value;
        router.push(
          route.workspace(slug) +
            (project ? "?project=" + encodeURIComponent(project) : ""),
          { scroll: false }
        );
      }}
    >
      <option value="">All repositories</option>
      {projects.map((project) => (
        <option key={project.id} value={project.id}>
          {project.fullName}
        </option>
      ))}
    </select>
  );
}
const levels = [
  ["Observe", "Inspect rule matches without changing GitHub."],
  ["Suggest", "Shadow Mode can recommend actions. You decide what to do next."],
  ["Undo", "Planned. Allow only actions with a safe reversal."],
  ["Act", "Planned. Run permitted actions within repository safeguards."]
];
export function Automation({ href }: { href: string }) {
  const [index, setIndex] = useState(1);
  return (
    <section className="dash-card">
      <h2>Automation</h2>
      <p>Explore policy trust levels.</p>
      <div className="levels">
        {levels.map(([name], i) => (
          <button
            key={name}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
          >
            <span aria-hidden>›</span>
            {name}
          </button>
        ))}
      </div>
      <div className="rounded-lg bg-[#eaf4ff] p-4 text-xs" aria-live="polite">
        <b>{index > 1 ? "Planned level" : "Shadow Mode"}</b>
        <p className="mt-1">{levels[index][1]}</p>
        <a
          className="mt-3 inline-block font-medium text-[#154ea9] hover:underline"
          href={href}
        >
          Open Autopilot ↗
        </a>
      </div>
    </section>
  );
}
