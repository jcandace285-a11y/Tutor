// Netlify Function: GET /api/agents lists the five tutor agents.
import { agentList } from "../../src/chat.js";

export default async (): Promise<Response> => Response.json(agentList());

export const config = { path: "/api/agents" };
