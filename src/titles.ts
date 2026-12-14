export function isEaFcTitle(name: string): boolean {
  const title = name.replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
  return /\bEA\s*(?:SPORTS\s*)?FC(?=\b|\d)/i.test(title) ||
    /^FC\s*\d{2,4}\b/i.test(title);
}
