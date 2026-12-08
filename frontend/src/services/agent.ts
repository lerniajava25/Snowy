// AI agent endpoint (owner: developer 3). All requests go through the shared client in services/api.ts.
import type { AgentQueryRequest, AgentQueryResponse } from '../types/api'
import { isSafeIntegerAtLeast, readJson, sendAuthorized } from './api'

// POST /agent/queries. AGENT and ADMIN only. The answer is a suggestion; nothing is stored or sent.
export async function askAgent(question: string, signal?: AbortSignal): Promise<AgentQueryResponse> {
    const body: AgentQueryRequest = { question }
    const response = await sendAuthorized('/agent/queries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
    })
    return readJson(response, isAgentQueryResponse)
}

function isAgentQueryResponse(data: unknown): data is AgentQueryResponse {
    if (typeof data !== 'object' || data === null) return false
    const value = data as Record<string, unknown>

    return (
        typeof value.answer === 'string' &&
        Array.isArray(value.reportIds) &&
        value.reportIds.every((id) => isSafeIntegerAtLeast(id, 1)) &&
        typeof value.generatedAt === 'string'
    )
}
