import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { INSTRUCTIONS, SCHEMA } from './management';

/** Both are set in Vercel. Without them the page explains how to switch the AI on. */
export const aiReady = () => !!process.env.ANTHROPIC_API_KEY && !!process.env.REPORT_AI_MODEL;

/** Sends the figures to Claude and returns its answer, or in plain words why there is none. */
export async function writeReport(data: unknown): Promise<{ answer: unknown } | { error: string }> {
  try {
    const m = await new Anthropic({ maxRetries: 1 }).beta.messages.stream({
      model: process.env.REPORT_AI_MODEL!, max_tokens: 16_000, system: INSTRUCTIONS,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      // If a safety check stops the answer by mistake, another Claude model writes it.
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      messages: [{ role: 'user', content: JSON.stringify(data) }],
    }, { signal: AbortSignal.timeout(270_000) }).finalMessage();
    if (m.stop_reason !== 'end_turn') { console.error('Report AI stopped:', m.stop_reason); return { error: 'Claude did not finish the report. Nothing was saved. Please try again.' }; }
    return { answer: JSON.parse(m.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) };
  } catch (e) {
    // Only the kind of failure is logged, never the figures.
    console.error('Report AI failed:', e instanceof Anthropic.APIError ? `${e.status} ${e.type}` : e instanceof Error ? e.name : 'unknown');
    if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) return { error: 'Claude took too long. Nothing was saved. Please try again.' };
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: 'Claude did not accept the key of this app. Check the key in Vercel.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'Claude is busy or the spending limit is reached. Try again later, or check the limit in the Claude Console.' };
    if (e instanceof Anthropic.BadRequestError) return { error: 'Claude refused the request. Most often the credit is used up: check Billing in the Claude Console.' };
    return { error: 'Claude could not be reached or gave no usable answer. Nothing was saved. Please try again.' };
  }
}
