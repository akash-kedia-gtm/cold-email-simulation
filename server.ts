import 'dotenv/config';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({limit: '5mb'}));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface LeadPayload {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  jobTitle: string;
  company: string;
  location: string;
}

function formatErrorMessage(err: unknown): {status: number; error: string} {
  if (err instanceof Error) {
    const msg = err.message;
    if (msg.includes('GEMINI_API_KEY')) {
      return {
        status: 500,
        error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
      };
    }
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
      return {
        status: 403,
        error: 'Gemini API key was rejected. Please verify your GEMINI_API_KEY in Settings > Secrets.',
      };
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return {
        status: 429,
        error: 'Gemini API quota exceeded. Please try again shortly or upgrade your key in Settings > Secrets.',
      };
    }
    return {status: 500, error: msg};
  }
  return {status: 500, error: 'Unexpected server error.'};
}

app.post('/api/simulate', async (req, res) => {
  try {
    const {campaignName, subject, body, leads} = req.body as {
      campaignName?: string;
      subject?: string;
      body?: string;
      leads?: LeadPayload[];
    };

    const leadSample = Array.isArray(leads) ? leads.slice(0, 15) : [];
    const leadSummary =
      leadSample.length > 0
        ? leadSample
            .map(
              (l, idx) =>
                `${idx + 1}. ${l.firstName} ${l.lastName} — ${l.jobTitle || 'Decision Maker'} at ${l.company || 'B2B Company'} (${l.location || 'Global'})`,
            )
            .join('\n')
        : '1. VP of Sales Operations at SaaS Company (North America)\n2. Head of Revenue Operations at B2B Tech Firm\n3. Director of Sales Strategy at Mid-Market Software';

    const emailSubject = subject?.trim() || 'Quick question about {{companyName}}';
    const emailBody =
      body?.trim() ||
      'Hi {{firstName}},\n\nNoticed {{companyName}} is growing its revenue team. Would love to share how teams like yours save 4+ hours a week on outbound research.\n\nOpen to a brief 10-minute chat this week?';

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Simulate how synthetic B2B buyers matching this lead list would respond to the cold outreach email below.

Campaign: ${campaignName || 'Untitled Campaign'}
Lead Audience Sample (${leads?.length || leadSample.length} total leads):
${leadSummary}

Current Email Draft:
Subject: ${emailSubject}
Body:
${emailBody}

Evaluate realistic B2B cold outreach performance metrics (openRate between 35 and 78, replyRate between 4 and 22, positiveRate between 2 and 14, negativeRate between 0.5 and 6). Provide a concrete, actionable recommendation sentence, and write an improved suggestedSubject and suggestedBody preserving personalization tokens like {{firstName}} and {{companyName}} (keep body concise, 55-90 words). Also provide 3 synthetic buyer reactions grounded in the roles/industries from the lead list.`,
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            openRate: {type: Type.NUMBER},
            openDelta: {type: Type.STRING, description: 'e.g. +4.1% or -1.2%'},
            replyRate: {type: Type.NUMBER},
            replyDelta: {type: Type.STRING, description: 'e.g. +2.3% or -0.8%'},
            positiveRate: {type: Type.NUMBER},
            positiveLabel: {type: Type.STRING, description: 'High, Moderate, or Low'},
            negativeRate: {type: Type.NUMBER},
            negativeLabel: {type: Type.STRING, description: 'Low, Moderate, or High'},
            recommendation: {type: Type.STRING},
            suggestedSubject: {type: Type.STRING},
            suggestedBody: {type: Type.STRING},
            buyerFeedback: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  personaName: {type: Type.STRING},
                  jobTitle: {type: Type.STRING},
                  company: {type: Type.STRING},
                  verdict: {type: Type.STRING, description: 'Positive, Neutral, or Negative'},
                  reaction: {type: Type.STRING},
                },
                required: ['personaName', 'jobTitle', 'company', 'verdict', 'reaction'],
              },
            },
          },
          required: [
            'openRate',
            'openDelta',
            'replyRate',
            'replyDelta',
            'positiveRate',
            'positiveLabel',
            'negativeRate',
            'negativeLabel',
            'recommendation',
            'suggestedSubject',
            'suggestedBody',
            'buyerFeedback',
          ],
        },
      },
    });

    const parsed = JSON.parse(response.text ?? '{}');
    res.json(parsed);
  } catch (err) {
    const {status, error} = formatErrorMessage(err);
    res.status(status).json({error});
  }
});

app.post('/api/email/assist', async (req, res) => {
  try {
    const {instruction, subject, body, leads, campaignName} = req.body as {
      instruction?: string;
      subject?: string;
      body?: string;
      leads?: LeadPayload[];
      campaignName?: string;
    };

    const leadSample = Array.isArray(leads) ? leads.slice(0, 8) : [];
    const audienceDesc =
      leadSample.length > 0
        ? leadSample.map((l) => `${l.jobTitle} at ${l.company} (${l.location})`).join('; ')
        : 'B2B Revenue & Sales Operations leaders';

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are an expert B2B outbound copywriter.
Campaign: ${campaignName || 'Untitled Campaign'}
Target Audience: ${audienceDesc}
User Instruction: ${instruction || 'Write a concise, personalized cold outreach email with a clear low-friction CTA.'}
Current Subject: ${subject || '(empty)'}
Current Body: ${body || '(empty)'}

Use personalization placeholders {{firstName}} and {{companyName}} naturally. Keep the email body under 95 words, conversational, zero fluff or hype.`,
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subject: {type: Type.STRING},
            body: {type: Type.STRING},
            note: {type: Type.STRING, description: '1-sentence rationale of what was improved'},
          },
          required: ['subject', 'body', 'note'],
        },
      },
    });

    const parsed = JSON.parse(response.text ?? '{}');
    res.json(parsed);
  } catch (err) {
    const {status, error} = formatErrorMessage(err);
    res.status(status).json({error});
  }
});

app.post('/api/leads/enrich', async (req, res) => {
  try {
    const {leads} = req.body as {leads?: LeadPayload[]};
    if (!Array.isArray(leads) || leads.length === 0) {
      res.status(400).json({error: 'No leads provided to enrich.'});
      return;
    }

    const batch = leads.slice(0, 35);
    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Enrich these B2B leads with an email verification assessment, buyer persona segment, and likely operational pain point based on their job title and company.

Leads:
${batch.map((l) => `- id: "${l.id}", name: "${l.firstName} ${l.lastName}", email: "${l.email}", title: "${l.jobTitle}", company: "${l.company}", location: "${l.location}"`).join('\n')}`,
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: {type: Type.STRING},
              verified: {type: Type.BOOLEAN},
              personaSegment: {type: Type.STRING},
              painPoint: {type: Type.STRING},
            },
            required: ['id', 'verified', 'personaSegment', 'painPoint'],
          },
        },
      },
    });

    const parsed = JSON.parse(response.text ?? '[]');
    res.json({enrichments: parsed});
  } catch (err) {
    const {status, error} = formatErrorMessage(err);
    res.status(status).json({error});
  }
});

app.post('/api/leads/lookalikes', async (req, res) => {
  try {
    const {sampleLeads, count} = req.body as {sampleLeads?: LeadPayload[]; count?: number};
    const requestedCount = Math.min(Math.max(Number(count) || 5, 1), 10);
    const sample = Array.isArray(sampleLeads) ? sampleLeads.slice(0, 6) : [];

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate ${requestedCount} realistic synthetic B2B lookalike leads matching the role seniority, industry, and geography of these sample leads:
${sample.map((l) => `- ${l.jobTitle} at ${l.company} (${l.location})`).join('\n') || '- Sales Operations Manager at B2B SaaS (Bengaluru, India)'}

Return plausible realistic names, business emails, job titles, companies, and locations that are distinct from the sample leads.`,
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              firstName: {type: Type.STRING},
              lastName: {type: Type.STRING},
              email: {type: Type.STRING},
              jobTitle: {type: Type.STRING},
              company: {type: Type.STRING},
              location: {type: Type.STRING},
            },
            required: ['firstName', 'lastName', 'email', 'jobTitle', 'company', 'location'],
          },
        },
      },
    });

    const parsed = JSON.parse(response.text ?? '[]');
    res.json({leads: parsed});
  } catch (err) {
    const {status, error} = formatErrorMessage(err);
    res.status(status).json({error});
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
