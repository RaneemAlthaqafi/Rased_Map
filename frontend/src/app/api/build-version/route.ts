/**
 * Lightweight frontend health endpoint.
 *
 * Kept for Docker healthcheck only. It intentionally avoids build timestamps
 * and auto-reload logic so the dashboard cannot get stuck in a version loop.
 */

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const payload = {
    status: "ok",
    app: "rased-frontend",
    git_sha: process.env.GIT_SHA ?? process.env.NEXT_PUBLIC_RASED_BUILD_SHA ?? "dev",
    image_tag: process.env.RASED_IMAGE_TAG ?? process.env.NEXT_PUBLIC_RASED_IMAGE_TAG ?? "local",
    base_path: process.env.RASED_BASE_PATH ?? process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "",
    build_date: process.env.BUILD_DATE ?? "unknown",
    served_at: new Date().toISOString(),
  };

  return new Response(
    JSON.stringify(payload),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    },
  );
}
