// Netlify Function: POST /api/chat streams a tutor agent's reply.
import { chatResponse } from "../../src/chat.js";

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const body = await req.json().catch(() => null);
  return chatResponse(body);
};

export const config = { path: "/api/chat" };
