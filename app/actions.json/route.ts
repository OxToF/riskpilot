// Solana Actions discovery: lets Blink clients map /dca on this site to the Action API.
export const dynamic = "force-static";
const HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
export async function GET() {
  return Response.json({ rules: [{ pathPattern: "/dca", apiPath: "/api/actions/dca" }, { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] }, { headers: HEADERS });
}
export async function OPTIONS() {
  return new Response(null, { headers: HEADERS });
}
