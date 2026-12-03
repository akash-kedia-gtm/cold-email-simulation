export type CampaignTab = 'leads' | 'email' | 'simulate';

export type CampaignStatus = 'Draft' | 'Active' | 'Paused' | 'Completed';
export type CampaignType = 'Email Sequence' | 'Automated Outreach';

export type LeadStatus = 'default' | 'interested' | 'unsubscribed' | 'negative';

export interface Lead {
  csvValues?: Record<string,string>;
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  jobTitle: string;
  company: string;
  location: string;
  status: LeadStatus;
  verified: boolean;
  personaSegment?: string;
  painPoint?: string;
}

export interface EmailVariant {
  id: string;
  label: string;
  subject: string;
  body: string;
}

export interface EmailStep {
  id: string;
  stepNumber: number;
  delayDays: number;
  variants: EmailVariant[];
  activeVariantId: string;
}

export interface BuyerFeedbackItem {
  personaName: string;
  jobTitle: string;
  company: string;
  verdict: string;
  reaction: string;
}

export interface SimulationResult {
  openRate: number;
  openDelta: string;
  replyRate: number;
  replyDelta: string;
  positiveRate: number;
  positiveLabel: string;
  negativeRate: number;
  negativeLabel: string;
  recommendation: string;
  suggestedSubject: string;
  suggestedBody: string;
  buyerFeedback: BuyerFeedbackItem[];
  ranAt: string;
}

export interface CampaignSettings {
  dailyLimit: number;
  trackOpens: boolean;
  trackClicks: boolean;
  stopOnReply: boolean;
}

export interface Campaign {
  userId?: string;
  savedLeadCount?: number;
  id: string;
  name: string;
  type: CampaignType;
  status: CampaignStatus;
  tags: string[];
  leads: Lead[];
  steps: EmailStep[];
  simulation: SimulationResult | null;
  createdAt: string;
  updatedAt: string;
  launchedAt?: string;
  settings: CampaignSettings;
}
