// Runs once when the Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startSummaryLoop } = await import("./lib/workbench/car-manager-summary");
  startSummaryLoop();
}
