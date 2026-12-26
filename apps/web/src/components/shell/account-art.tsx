import Image from "next/image";
import path from "@/app/landing/path.webp";

export function AccountArt() {
  return (
    <div className="relative h-24 overflow-hidden rounded-t-lg sm:h-32">
      <Image src={path} fill sizes="(max-width: 640px) 100vw, 580px" alt="" className="object-cover object-[center_63%]" />
    </div>
  );
}
