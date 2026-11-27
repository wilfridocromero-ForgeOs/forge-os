export function readAdaptiveSector(description) {
  if (typeof description !== "string") return "";
  return /^\[DIAG-01A:v1:([a-z]+)\](?:\r?\n|$)/.exec(description)?.[1] || "";
}
