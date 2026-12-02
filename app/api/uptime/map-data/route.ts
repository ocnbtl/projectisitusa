import assets from "@/data/runtime/data-assets.json";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { mapUrl: assets.bundles.map.url },
    { headers: { "Cache-Control": "no-store" } },
  );
}
