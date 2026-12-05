import type {EmailVariant} from '../types/campaign';
import {getGuestToken} from './createCampaign';

export async function saveEmailDraft(campaignId: string, stepId: string, variant: EmailVariant) {
  const response = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/email-sequence`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + await getGuestToken()},
    body: JSON.stringify({
      step_id: stepId, variant_id: variant.id, subject_line: variant.subject, email_body: variant.body,
    }),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The email service is unavailable. Check that the updated backend is running.');
  }
  const receipt = await response.json();
  if (!response.ok) throw new Error(receipt.error || 'Could not save the email draft. Please retry.');
  if (receipt.campaign_id !== campaignId || receipt.step_id !== stepId ||
      receipt.variant_id !== variant.id || !receipt.updated_at) {
    throw new Error('Could not confirm the draft save. Please retry.');
  }
}

export async function setPilotTarget(campaignId: string, stepId: string, variantId: string, signal: AbortSignal) {
  const res = await fetch('/api/campaigns/' + encodeURIComponent(campaignId) + '/pilot-target', {
    method: 'PUT', signal, headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + await getGuestToken()},
    body: JSON.stringify({step_id: stepId, variant_id: variantId}),
  });
  if (!res.ok) throw new Error('Could not synchronize the active email.');
}
