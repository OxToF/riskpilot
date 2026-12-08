import { news } from "@/lib/extras.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return json(() => news(), 600);
}
