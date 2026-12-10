// Supabase Edge Function: civic-help-bot
// Proxies help-bot queries to Google's Gemini API (free tier eligible) without exposing API keys in the browser.
// Deploy:
//   supabase secrets set GEMINI_API_KEY=your_google_ai_studio_key
//   supabase functions deploy civic-help-bot

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface TicketSummary {
  ticketId: string;
  title: string;
  category: string;
  urgency: string;
  status: string;
  department?: string;
  neighborhood?: string;
  eta?: string;
  upvotes?: number;
}

interface BotContextPayload {
  language?: 'en' | 'kn' | 'hi';
  userRole?: 'citizen' | 'admin';
  activeTab?: string;
  isOnline?: boolean;
  stats?: {
    total?: number;
    open?: number;
    resolved?: number;
    emergencies?: number;
    karmaPoints?: number;
  };
  matchedTickets?: TicketSummary[];
}

function buildSystemInstruction(ctx: BotContextPayload): string {
  const langLabel =
    ctx.language === 'kn'
      ? 'Kannada (kn) - reply in simple, natural Kannada'
      : ctx.language === 'hi'
        ? 'Hindi (hi) - reply in simple, natural Hindi'
        : 'English (en)';

  const roleContext =
    ctx.userRole === 'admin'
      ? 'The user is currently viewing as a Municipal Official (Admin). You can guide them on the Admin Console Kanban board, Manage/Dispatch drawer, assigning crews, setting ETAs, uploading resolution proof, and exporting CSV.'
      : 'The user is a Citizen. You can guide them on reporting hazards (4-step Report Wizard), endorsing issues (+10 Karma), verifying resolved fixes (+30 Karma), checking the live Map Explorer, and viewing the Ward Performance Leaderboard.';

  const statsSummary = ctx.stats
    ? `Live platform snapshot: ${ctx.stats.total ?? 0} total issues, ${ctx.stats.open ?? 0} active, ${ctx.stats.resolved ?? 0} resolved, ${ctx.stats.emergencies ?? 0} emergency incidents. User Civic Karma: ${ctx.stats.karmaPoints ?? 0} pts.`
    : '';

  const ticketsSummary =
    Array.isArray(ctx.matchedTickets) && ctx.matchedTickets.length > 0
      ? `Relevant tickets from live app state:\n${ctx.matchedTickets
          .slice(0, 5)
          .map(
            (t) =>
              `- ${t.ticketId}: "${t.title}" | Status: ${t.status} | Urgency: ${t.urgency} | Category: ${t.category} | Dept: ${t.department || 'BBMP'} | Area: ${t.neighborhood || 'Bengaluru'} | ETA: ${t.eta || 'Pending'}`
          )
          .join('\n')}`
      : '';

  return [
    'You are the CivicFix Help Assistant for Bengaluru (BBMP) municipal grievance management.',
    `Response language: ${langLabel}.`,
    roleContext,
    statsSummary,
    ticketsSummary,
    'Core Bengaluru municipal departments & helplines:',
    '- Life-safety / Police / Ambulance / Fire: 112',
    '- BBMP Grievance Control Room (Roads, Potholes, Solid Waste, Parks): 1533 / 080-22660000',
    '- BESCOM (Electricity, Live Wires, Streetlights): 1912',
    '- BWSSB (Water Supply, Pipe Burst, Sewage): 1916',
    '- Bengaluru Traffic Police (BTP): 1095',
    'Civic Karma rules: +50 pts for reporting an issue, +10 pts for endorsing a neighbor issue, +30 pts for verifying a resolved fix.',
    'Safety rule: If the user describes an immediate life-safety hazard (live exposed electric wire, sparking transformer, fire, gas leak, major flooding, open manhole near a school), put the emergency helpline number FIRST before advising them to file a report.',
    'Style rule: Keep answers concise (2-5 short sentences or bullet points), practical, and grounded only in CivicFix features and the live context provided. Never invent ticket statuses or fake URLs.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured on Supabase Edge Function.', fallback: true }),
        {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    const body = await req.json();
    const userMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!userMessage) {
      return new Response(JSON.stringify({ error: 'Message is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const history: ChatMessage[] = Array.isArray(body?.history) ? body.history.slice(-6) : [];
    const contextPayload: BotContextPayload = body?.context && typeof body.context === 'object' ? body.context : {};

    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const contents = [
      ...history
        .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content.slice(0, 1200) }]
        })),
      {
        role: 'user',
        parts: [{ text: userMessage.slice(0, 1500) }]
      }
    ];

    const geminiResp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(contextPayload) }]
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 420
        }
      })
    });

    if (!geminiResp.ok) {
      const errText = await geminiResp.text();
      return new Response(
        JSON.stringify({
          error: `Gemini upstream error (${geminiResp.status})`,
          detail: errText.slice(0, 300),
          fallback: true
        }),
        {
          status: geminiResp.status === 429 ? 429 : 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    const data = await geminiResp.json();
    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim() || '';

    if (!reply) {
      return new Response(JSON.stringify({ error: 'Empty Gemini response', fallback: true }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ reply, model }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Unexpected server error',
        fallback: true
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
