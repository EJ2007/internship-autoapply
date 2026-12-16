/** Lowercase, strip accents and punctuation, collapse spaces. "Prénom *" -> "prenom" */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(required\)|\brequired\b|\(optional\)|\boptional\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** "firstName" / "first_name" / "applicant.firstName" -> "first name" (for name/id attributes). */
export function humanizeIdentifier(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.[\]:]+/g, " ")
    .trim();
}

export function cleanText(s: string | null | undefined, max = 200): string {
  return (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
