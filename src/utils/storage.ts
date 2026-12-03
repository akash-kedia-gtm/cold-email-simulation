import type {Campaign, CampaignType} from '../types/campaign';

const STORAGE_KEY = 'outreachlab_campaigns_v1';

export function loadCampaigns(): Campaign[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCampaigns(campaigns: Campaign[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(campaigns));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function createNewCampaign(type: CampaignType = 'Email Sequence'): Campaign {
  const now = new Date().toISOString();
  const variantId = `var_${Date.now()}_a`;
  const stepId = `step_${Date.now()}_1`;

  return {
    id: `camp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: 'Untitled Campaign',
    type,
    status: 'Draft',
    tags: type === 'Automated Outreach' ? ['Automated', 'Outbound'] : ['Outbound'],
    leads: [],
    steps: [
      {
        id: stepId,
        stepNumber: 1,
        delayDays: 0,
        activeVariantId: variantId,
        variants: [
          {
            id: variantId,
            label: 'A',
            subject: '',
            body: '',
          },
        ],
      },
    ],
    simulation: null,
    createdAt: now,
    updatedAt: now,
    settings: {
      dailyLimit: 50,
      trackOpens: true,
      trackClicks: true,
      stopOnReply: true,
    },
  };
}
