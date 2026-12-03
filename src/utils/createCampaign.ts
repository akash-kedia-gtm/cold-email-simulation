import type {CampaignType} from '../types/campaign';
import {createNewCampaign} from './storage';

const guestKey = 'outreachlab_guest_token_v1';
const pendingKey = 'outreachlab_pending_create_v1';

export async function getGuestToken() {
  // Serialize first use across tabs so both get the same browser identity.
  return navigator.locks.request(guestKey, () => {
    const existing = localStorage.getItem(guestKey);
    if (existing) return existing;
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(guestKey, token);
    return token;
  });
}

export async function persistNewCampaign(type: CampaignType, dailyLimit: number) {
  const token = await getGuestToken();
  const previous = sessionStorage.getItem(pendingKey);
  const draft = previous ? JSON.parse(previous) : null;
  const request = draft?.type === type && draft.daily_limit === dailyLimit
    ? draft
    : {campaign_id: crypto.randomUUID(), type, daily_limit: dailyLimit};
  sessionStorage.setItem(pendingKey, JSON.stringify(request));

  const response = await fetch('/api/campaigns', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
    body: JSON.stringify(request),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Campaign service unavailable. Please retry.');
  }
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 409) sessionStorage.removeItem(pendingKey);
    throw new Error(data.error || 'Could not save the campaign. Please retry.');
  }
  if (data.campaign_id !== request.campaign_id || !data.user_id || !data.created_at) {
    throw new Error('Could not confirm the save. Please retry.');
  }
  const campaign = createNewCampaign(data.type, data.campaign_id, data.created_at);
  campaign.userId = data.user_id;
  campaign.name = data.name;
  campaign.status = data.status;
  campaign.tags = data.tags;
  campaign.updatedAt = data.updated_at;
  campaign.settings = {dailyLimit: data.daily_limit, trackOpens: data.track_opens,
    trackClicks: data.track_clicks, stopOnReply: data.stop_on_reply};
  sessionStorage.removeItem(pendingKey);
  return campaign;
}
