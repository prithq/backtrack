import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, Github } from "lucide-react";
import { repo } from "@/library";
import { Search } from "./search";

function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Backtrack documentation home">
      <Image src="/icon.svg" width={23} height={21} alt="" />
      backtrack<span>Docs</span>
    </Link>
  );
}

export function Header({ menu }: { menu?: React.ReactNode }) {
  return (
    <header className="mast">
      <div className={menu ? "bar" : "bar wrap"}>
        {menu}
        <Brand />
        {menu ? (
          <Search />
        ) : (
          <nav aria-label="Primary">
            <a href="/#guides">Guides</a>
            <a href="/#library">Browse docs</a>
            <Link href="/project/availability">Availability</Link>
          </nav>
        )}
        <div className="tools">
          <a href={repo} aria-label="GitHub repository">
            <Github size={19} />
            <span>GitHub</span>
          </a>
          <a href="https://backtracks.in" className="visit">
            Backtrack <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="wrap">
      <div>
        <Brand />
        <p>Built for the people who keep open source moving.</p>
      </div>
      <nav aria-label="Footer">
        <a href={repo}>GitHub</a>
        <Link href="/project/changelog">Changelog</Link>
        <Link href="/developers/contributing">Contribute</Link>
        <a href={repo + "/issues"}>
          Report an issue <ArrowUpRight size={14} />
        </a>
      </nav>
    </footer>
  );
}
