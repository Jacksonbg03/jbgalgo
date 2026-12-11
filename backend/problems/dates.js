// Dates on the command line are Jakarta time: "YYYY-MM-DD HH:MM", or "YYYY-MM-DD" (then `defaultTime` is used).
export function parseJakarta(value, name, defaultTime = "23:59:59") {
  if (value === undefined) return undefined;
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?$/);
  if (!m) throw new Error(`--${name} must be YYYY-MM-DD or "YYYY-MM-DD HH:MM" (Jakarta time)`);
  return `${m[1]}T${m[2] ? `${m[2]}:00` : defaultTime}+07:00`;
}

export const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
};
