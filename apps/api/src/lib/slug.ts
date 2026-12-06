import crypto from "node:crypto";

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "kost";
}

/** Slug dengan akhiran acak pendek agar hampir pasti unik. */
export const uniqueSlug = (text: string): string =>
  `${slugify(text)}-${crypto.randomBytes(3).toString("hex")}`;
