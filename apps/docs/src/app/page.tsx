import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Compass,
  SlidersHorizontal,
  Server
} from "lucide-react";
import { groups } from "@/library";
import { Header, Footer } from "@/components/chrome";
import { Search } from "@/components/search";
import landscape from "../../../web/src/app/landing/path.webp";
import "./home.css";

const paths = [
  {
    title: "Get started",
    href: "/start/quickstart",
    icon: Compass,
    text: "Connect a project and review your first conversation."
  },
  {
    title: "Core concepts",
    href: "/concepts/inbox",
    icon: BookOpen,
    text: "Learn how signals become priorities in your inbox."
  },
  {
    title: "Write a policy",
    href: "/policies/writing",
    icon: SlidersHorizontal,
    text: "Preview a rule against your repository in Shadow Mode."
  },
  {
    title: "Self-host",
    href: "/hosting/installation",
    icon: Server,
    text: "Run the web app, API and worker on your own machine."
  }
];

export const metadata = { alternates: { canonical: "/" } };
export default function Home() {
  return (
    <>
      <Header />
      <main id="main" className="wrap">
        <section className="landscape">
          <Image
            src={landscape}
            alt=""
            fill
            preload
            sizes="(min-width: 1280px) 1160px, 92vw"
          />
          <div className="welcome">
            <h1>
              Backtrack
              <br />
              documentation
            </h1>
            <p>
              Learn how to triage GitHub activity, understand what needs
              attention and set rules for your projects.
            </p>
            <Search hero />
          </div>
        </section>
        <nav id="guides" aria-label="Start here">
          {paths.map(({ title, text, href, icon: Icon }) => (
            <Link href={href} key={href}>
              <Icon size={22} strokeWidth={1.7} />
              <h2>
                {title} <ArrowUpRight size={17} />
              </h2>
              <p>{text}</p>
            </Link>
          ))}
        </nav>
        <section id="library">
          <h2>Browse the docs</h2>
          <div className="directory">
            {groups.map((group) => (
              <section id={group.key} key={group.key}>
                <h3>{group.title}</h3>
                <ul>
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href}>{link.title}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
