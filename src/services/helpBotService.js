import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { analyzeIssueContent } from '../utils/triageEngine';

const HELPLINES_TEXT = {
  en: 'Emergency Police/Fire/Ambulance: 112 | BBMP Control Room: 1533 / 080-22660000 | BESCOM (Power): 1912 | BWSSB (Water/Sewage): 1916 | Traffic Police: 1095',
  kn: 'ತುರ್ತು ಪೊಲೀಸ್/ಆಂಬ್ಯುಲೆನ್ಸ್: 112 | ಬಿಬಿಎಂಪಿ: 1533 / 080-22660000 | ಬೆಸ್ಕಾಂ (ವಿದ್ಯುತ್): 1912 | ಜಲಮಂಡಳಿ (ನೀರು): 1916 | ಸಂಚಾರ ಪೊಲೀಸ್: 1095',
  hi: 'आपातकाल/पुलिस/एम्बुलेंस: 112 | बीबीएमपी: 1533 / 080-22660000 | बेस्कॉम (बिजली): 1912 | जल बोर्ड: 1916 | ट्रैफिक पुलिस: 1095'
};

function findMatchingTickets(query, issues = []) {
  const q = query.trim().toLowerCase();
  if (!q || !Array.isArray(issues)) return [];

  // Exact ticket ID match like #CIVIC-8340 or CIVIC-8340 or 8340
  const ticketMatch = q.match(/#?civic[-_\s]?(\d{3,6})|(?:\b(\d{4})\b)/i);
  if (ticketMatch) {
    const num = ticketMatch[1] || ticketMatch[2];
    const exact = issues.filter(
      (i) => i && (i.ticketId || '').toLowerCase().includes(num)
    );
    if (exact.length > 0) return exact.slice(0, 3);
  }

  // Fuzzy match by keywords (>3 chars) in title/neighborhood/category
  const tokens = q
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['issue', 'status', 'report', 'about', 'what', 'where', 'show', 'help', 'ticket'].includes(w));

  if (tokens.length === 0) return [];

  return issues
    .filter((issue) => {
      if (!issue) return false;
      const hay = `${issue.ticketId || ''} ${issue.title || ''} ${issue.category || ''} ${issue.location?.neighborhood || ''} ${issue.location?.address || ''}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    })
    .slice(0, 3);
}

function isEmergencyQuery(lower) {
  return [
    '112', '1912', '1916', '1533', '1095',
    'helpline', 'hotline', 'emergency', 'ambulance', 'police',
    'live wire', 'exposed wire', 'sparking', 'electrocution', 'fire', 'gas leak', 'flooding', 'sinkhole', 'collapse'
  ].some((kw) => lower.includes(kw));
}

function isReportIntent(lower) {
  return [
    'report', 'submit', 'complaint', 'file a', 'log a', 'pothole', 'garbage', 'trash',
    'streetlight', 'water leak', 'pipe burst', 'sewage', 'drain', 'manhole', 'fallen tree',
    'ದೂರು', 'शिकायत'
  ].some((kw) => lower.includes(kw));
}

/**
 * Derive smart UI quick-action buttons from the user query and live state.
 */
export function buildSuggestedActions(query, context = {}) {
  const lower = (query || '').toLowerCase();
  const { issues = [], role = 'citizen' } = context;
  const actions = [];

  const matched = findMatchingTickets(query, issues);
  if (matched.length > 0) {
    actions.push({
      id: `open-${matched[0].id}`,
      type: 'open_issue',
      label: `Open ${matched[0].ticketId}`,
      issue: matched[0]
    });
  }

  if (isReportIntent(lower)) {
    const triage = analyzeIssueContent(query, query);
    const shouldPrefill =
      query.trim().split(/\s+/).length >= 3 &&
      triage.detectedKeywords[0] !== 'general report';

    actions.push({
      id: 'start-report',
      type: 'start_report',
      label: shouldPrefill
        ? `Report (${triage.category} · ${triage.urgency})`
        : 'Open Report Wizard',
      draft: shouldPrefill
        ? {
            title: query.trim().slice(0, 80),
            description: query.trim(),
            category: triage.category,
            urgency: triage.urgency,
            triageNote: triage
          }
        : null
    });
  }

  if (lower.includes('map') || lower.includes('nearby') || lower.includes('heatmap') || lower.includes('gps')) {
    actions.push({ id: 'nav-map', type: 'navigate', tab: 'map', label: 'Open Map Explorer' });
  }

  if (lower.includes('ward') || lower.includes('sla') || lower.includes('leaderboard') || lower.includes('ranking')) {
    actions.push({ id: 'nav-wards', type: 'navigate', tab: 'wards', label: 'View Ward Index' });
  }

  if (lower.includes('karma') || lower.includes('badge') || lower.includes('point') || lower.includes('level')) {
    actions.push({ id: 'open-karma', type: 'open_karma', label: 'View Civic Karma' });
  }

  if (role === 'admin' && (lower.includes('admin') || lower.includes('dispatch') || lower.includes('kanban') || lower.includes('crew'))) {
    actions.push({ id: 'nav-admin', type: 'navigate', tab: 'admin', label: 'Open Admin Console' });
  }

  return actions.slice(0, 3);
}

/**
 * Zero-cost client-side CivicFix assistant (used offline, in demo mode, or as fallback).
 */
export function generateLocalBotResponse(query, context = {}) {
  const {
    language = 'en',
    role = 'citizen',
    issues = [],
    userKarma = { points: 0, reportsCount: 0, endorsementsCount: 0, verificationsCount: 0 },
    offlineQueue = [],
    isOnline = true
  } = context;

  const trimmed = (query || '').trim();
  const lower = trimmed.toLowerCase();
  const actions = buildSuggestedActions(trimmed, context);

  // 1. Emergency & helplines
  if (isEmergencyQuery(lower)) {
    const prefix =
      language === 'kn'
        ? '🚨 ತುರ್ತು ಪರಿಸ್ಥಿತಿ ಇದ್ದರೆ ತಕ್ಷಣ ಸಹಾಯವಾಣಿಗೆ ಕರೆ ಮಾಡಿ:\n'
        : language === 'hi'
          ? '🚨 आपातकालीन स्थिति में तुरंत हेल्पलाइन पर कॉल करें:\n'
          : '🚨 For immediate life-safety hazards, call the helpline first:\n';

    const suffix =
      language === 'kn'
        ? '\n\nನಂತರ ನೀವು ಕೆಳಗಿನ ಬಟನ್ ಮೂಲಕ ನಾಗರಿಕ ದೂರನ್ನು ದಾಖಲಿಸಬಹುದು.'
        : language === 'hi'
          ? '\n\nइसके बाद आप नीचे दिए बटन से नागरिक शिकायत दर्ज कर सकते हैं।'
          : '\n\nOnce everyone is safe, you can also log the incident in CivicFix for BBMP/BESCOM/BWSSB tracking.';

    return {
      reply: `${prefix}${HELPLINES_TEXT[language] || HELPLINES_TEXT.en}${suffix}`,
      source: 'local',
      actions
    };
  }

  // 2. Specific ticket lookup (#CIVIC-XXXX or keyword match)
  const isTicketLookup = /#?civic[-_\s]?\d+/i.test(lower) || lower.includes('status') || lower.includes('ticket');
  const matchedTickets = findMatchingTickets(trimmed, issues);
  if (isTicketLookup && matchedTickets.length > 0) {
    const lines = matchedTickets.map(
      (t) =>
        `• ${t.ticketId} — "${t.title}"\n  Status: ${t.status} | Urgency: ${t.urgency} | Dept: ${t.department} | ETA: ${t.eta || 'Pending'}`
    );
    return {
      reply: `Here is what I found in live grievances:\n${lines.join('\n')}`,
      source: 'local',
      actions
    };
  }

  // 3. Civic Karma & Badges
  if (lower.includes('karma') || lower.includes('point') || lower.includes('badge') || lower.includes('level')) {
    const pts = userKarma?.points ?? 0;
    const level = Math.floor(pts / 100) + 1;
    const toNext = 100 - (pts % 100);
    return {
      reply:
        language === 'kn'
          ? `🏅 ನಿಮ್ಮ ನಾಗರಿಕ ಕರ್ಮ: ${pts} ಅಂಕಗಳು (ಹಂತ ${level}). ಮುಂದಿನ ಹಂತಕ್ಕೆ ${toNext} ಅಂಕಗಳು ಬೇಕು.\n• ದೂರು ಸಲ್ಲಿಕೆ: +50 ಅಂಕಗಳು\n• ಬೆಂಬಲ (Endorse): +10 ಅಂಕಗಳು\n• ಪರಿಹಾರ ಪರಿಶೀಲನೆ: +30 ಅಂಕಗಳು`
          : language === 'hi'
            ? `🏅 आपका नागरिक कर्म: ${pts} अंक (स्तर ${level})। अगले स्तर के लिए ${toNext} अंक शेष हैं।\n• शिकायत दर्ज करें: +50 अंक\n• समर्थन (Endorse): +10 अंक\n• समाधान सत्यापित करें: +30 अंक`
            : `🏅 Your Civic Karma: ${pts} pts (Level ${level}, ${toNext} pts to Level ${level + 1}).\nEarn Karma by:\n• Reporting an issue: +50 pts\n• Endorsing a neighbor's report: +10 pts\n• Verifying a resolved fix: +30 pts`,
      source: 'local',
      actions
    };
  }

  // 4. Offline & Sync status
  if (lower.includes('offline') || lower.includes('sync') || lower.includes('queue')) {
    return {
      reply: `📶 Connection status: ${isOnline ? 'Online' : 'Offline'}. Pending offline queue: ${offlineQueue.length} item(s). When offline, CivicFix saves reports locally and auto-syncs them to Supabase as soon as your network reconnects.`,
      source: 'local',
      actions
    };
  }

  // 5. Admin / Dispatch workflow
  if (lower.includes('admin') || lower.includes('dispatch') || lower.includes('kanban') || lower.includes('crew') || lower.includes('csv')) {
    return {
      reply:
        role === 'admin'
          ? '🛡️ In the Admin Console, you can drag tickets across Kanban columns, click "Manage" to assign field crews & ETAs, upload Before/After proof photos, or export CSV reports.'
          : '🛡️ The Admin Console is available to Municipal Officials (or when switching to an Admin demo account via Sign In → Quick Demo). Citizens can track every status update in real time from the Feed or Map.',
      source: 'local',
      actions
    };
  }

  // 6. Ward rankings / Map Explorer
  if (lower.includes('ward') || lower.includes('sla') || lower.includes('ranking') || lower.includes('leaderboard')) {
    const resolved = issues.filter((i) => i.status === 'Resolved').length;
    const rate = issues.length > 0 ? Math.round((resolved / issues.length) * 100) : 0;
    return {
      reply: `📊 Citywide resolution rate is currently ${rate}% (${resolved} of ${issues.length} logged tickets resolved). Open the Ward Index tab to compare Bengaluru ward SLA turnaround times, ratings, and ward engineer contacts.`,
      source: 'local',
      actions
    };
  }

  if (lower.includes('map') || lower.includes('heatmap') || lower.includes('gps') || lower.includes('cluster')) {
    return {
      reply: '🗺️ Map Explorer plots all Bengaluru grievances on OpenStreetMap with urgency color pins, marker clusters, a hotspot density heatmap toggle, and "My GPS" centering.',
      source: 'local',
      actions
    };
  }

  // 7. Issue reporting & AI triage preview
  if (isReportIntent(lower)) {
    const triage = analyzeIssueContent(trimmed, trimmed);
    const hasSpecificKeywords = triage.detectedKeywords[0] !== 'general report';

    if (hasSpecificKeywords) {
      return {
        reply: `🤖 AI Triage preview for your description:\n• Category: ${triage.category}\n• Suggested Urgency: ${triage.urgency}\n• Routed Department: ${triage.suggestedDepartment}\n• Reasoning: ${triage.reasoning}\n\nClick the button below to launch the 4-step Report Wizard pre-filled with these details (or add a photo & GPS pin).`,
        source: 'local',
        actions
      };
    }

    return {
      reply:
        language === 'kn'
          ? '📝 ದೂರು ಸಲ್ಲಿಸಲು "ದೂರು ಸಲ್ಲಿಸಿ" ಕ್ಲಿಕ್ ಮಾಡಿ: 1) ಫೋಟೋ ಸೇರಿಸಿ, 2) ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ ಗುರುತಿಸಿ, 3) ವಿವರ ಅಥವಾ ಧ್ವನಿ ಟೈಪಿಂಗ್ ಬಳಸಿ, 4) ಸಲ್ಲಿಸಿ (+50 ಕರ್ಮ!).'
          : language === 'hi'
            ? '📝 शिकायत दर्ज करने के लिए 4 आसान चरण हैं: 1) फोटो जोड़ें, 2) मैप पर स्थान चुनें, 3) विवरण लिखें या बोलें (Voice-to-Text), 4) सबमिट करें (+50 कर्म अंक!)।'
            : '📝 Reporting takes 4 quick steps: 1) Upload or pick a photo, 2) Pin the location on the map (or tap GPS), 3) Describe the issue (with optional Voice-to-Text + AI auto-triage), and 4) Submit to get your receipt & +50 Karma!',
      source: 'local',
      actions
    };
  }

  // 8. Keyword match fallback on live issues
  if (matchedTickets.length > 0) {
    const lines = matchedTickets.map(
      (t) => `• ${t.ticketId}: "${t.title}" (${t.status} · ${t.urgency})`
    );
    return {
      reply: `I found related civic reports:\n${lines.join('\n')}\n\nWant to check one of them or report a new hazard?`,
      source: 'local',
      actions
    };
  }

  // 9. General help overview
  const openCount = issues.filter((i) => i.status !== 'Resolved').length;
  return {
    reply:
      language === 'kn'
        ? `ನಮಸ್ಕಾರ! ನಾನು CivicFix ಸಹಾಯಕ. ಪ್ರಸ್ತುತ ${openCount} ಸಕ್ರಿಯ ದೂರುಗಳಿವೆ.\nನಾನು ನಿಮಗೆ ಇವುಗಳಲ್ಲಿ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ:\n• ದೂರು ಸಲ್ಲಿಕೆ ಮತ್ತು ಇಲಾಖೆ ಮಾರ್ಗದರ್ಶನ (BBMP/BESCOM/BWSSB)\n• #CIVIC ಟಿಕೆಟ್ ಸ್ಥಿತಿ ಪರಿಶೀಲನೆ\n• ತುರ್ತು ಸಹಾಯವಾಣಿಗಳು (112, 1533, 1912, 1916)`
        : language === 'hi'
          ? `नमस्ते! मैं CivicFix सहायक हूँ। अभी ${openCount} सक्रिय शिकायतें हैं।\nमैं आपकी मदद कर सकता हूँ:\n• नई शिकायत दर्ज करना और सही विभाग (BBMP/BESCOM/BWSSB) चुनना\n• #CIVIC टिकट की स्थिति देखना\n• आपातकालीन हेल्पलाइन (112, 1533, 1912, 1916)`
          : `Hi! I'm the CivicFix Assistant (${openCount} active city issues right now). Ask me to:\n• Classify & pre-fill a report (e.g. "pothole on 100ft road Indiranagar")\n• Check a ticket status (e.g. "status of #CIVIC-8340")\n• Get Bengaluru emergency helplines (112, 1533, 1912, 1916)\n• Check your Civic Karma, Ward rankings, or Map features`,
    source: 'local',
    actions
  };
}

/**
 * Calls Supabase Edge Function (`civic-help-bot`) backed by Gemini free tier,
 * and gracefully falls back to the local CivicFix assistant when offline,
 * unconfigured, rate-limited (429), or unreachable.
 */
export async function askCivicHelpBot({ message, history = [], context = {} }) {
  const {
    language = 'en',
    role = 'citizen',
    activeTab = 'home',
    isOnline = true,
    issues = [],
    userKarma = {}
  } = context;

  const actions = buildSuggestedActions(message, context);

  // Use local smart assistant immediately if offline or Supabase isn't configured
  if (!isOnline || !isSupabaseConfigured || !supabase?.functions?.invoke) {
    return generateLocalBotResponse(message, context);
  }

  // Build PII-free context snapshot for the Edge Function
  const matchedTickets = findMatchingTickets(message, issues).map((t) => ({
    ticketId: t.ticketId,
    title: t.title,
    category: t.category,
    urgency: t.urgency,
    status: t.status,
    department: t.department,
    neighborhood: t.location?.neighborhood,
    eta: t.eta,
    upvotes: t.upvotes
  }));

  const stats = {
    total: issues.length,
    open: issues.filter((i) => i.status !== 'Resolved').length,
    resolved: issues.filter((i) => i.status === 'Resolved').length,
    emergencies: issues.filter((i) => i.urgency === 'Emergency' && i.status !== 'Resolved').length,
    karmaPoints: userKarma?.points ?? 0
  };

  try {
    const { data, error } = await supabase.functions.invoke('civic-help-bot', {
      body: {
        message,
        history: history.slice(-6).map((m) => ({
          role: m.role,
          content: m.content
        })),
        context: {
          language,
          userRole: role,
          activeTab,
          isOnline,
          stats,
          matchedTickets
        }
      }
    });

    if (error || !data?.reply) {
      const fallback = generateLocalBotResponse(message, context);
      return {
        ...fallback,
        fallbackReason: error?.message || data?.error || 'Edge Function unavailable'
      };
    }

    return {
      reply: data.reply,
      source: 'supabase-gemini',
      model: data.model || 'gemini',
      actions
    };
  } catch (err) {
    const fallback = generateLocalBotResponse(message, context);
    return {
      ...fallback,
      fallbackReason: err?.message || 'Network error'
    };
  }
}
