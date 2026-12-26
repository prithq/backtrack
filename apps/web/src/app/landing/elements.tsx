import Image, { type StaticImageData } from "next/image";
import logo from "./wordmark.png";

export function Brand() {
  return (
    <a href="#top" className="brand" aria-label="Backtrack home">
      <Image src={logo} alt="Backtrack" width={260} priority />
    </a>
  );
}
export function Start({ children = "Get started" }: { children?: string }) {
  return (
    <a href="/sign-in" className="start">
      {children}
      <span aria-hidden>↗</span>
    </a>
  );
}
export function Title({
  label,
  lead,
  end,
}: {
  label: string;
  lead: string;
  end: string;
}) {
  return (
    <header>
      <span className="tag">{label}</span>
      <h2>
        {lead}
        <br />
        <strong>{end}</strong>
      </h2>
    </header>
  );
}
export function Art({
  src,
  hero = false,
}: {
  src: StaticImageData;
  hero?: boolean;
}) {
  return (
    <Image
      alt=""
      className="scene"
      src={src}
      fill
      sizes={hero ? "100vw" : "(max-width: 760px) 100vw, 55vw"}
      preload={hero}
    />
  );
}
import panels from "./panels.webp";
export function Panel({ index }: { index: number }) {
  return (
    <div className="panel" data-index={index}>
      <Image alt="" src={panels} fill sizes="(max-width:760px) 300vw, 1300px" />
    </div>
  );
}
