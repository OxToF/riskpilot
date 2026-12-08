import { sentiment } from "@/lib/extras.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return json(() => sentiment(), 600);
}
