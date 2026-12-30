import { defineCollections } from "fumadocs-mdx/macro";
import { z } from "zod";

export const articles = defineCollections({
  type: "doc",
  dir: "content",
  async: false,
  schema: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    order: z.number().int().positive()
  })
});
