import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX({ macro: { include: ["src/source.ts"] } });
export default withMDX({ devIndicators: false });
