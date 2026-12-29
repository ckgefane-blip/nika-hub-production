'use strict';
// Only application-owned messages may be exposed by the activity endpoints.
const reasons = new Map(Object.entries({
 unsupported_safeguards: 'Server-side checks require a supported native Claude route.',
 classification_blocked: 'Privacy rules prevent routing this request to an available model.',
 no_eligible_model: 'No available model meets the request requirements.',
 provider_terms_not_approved: 'The provider terms have not been approved.',
 request_too_large: 'The request exceeds the available model capacity.',
 provider_auth_failed: 'Provider authentication failed.',
 quota_exhausted: 'Provider quota is unavailable.',
 provider_failure: 'The upstream provider could not complete the request.',
 capability_unsatisfiable: 'The selected model lacks a required capability.',
 unknown_virtual_model: 'The requested routing profile is unknown.',
 invalid_request: 'Check the request format.',
 idempotency_conflict: 'This request identifier was already used with different input.',
 rate_limited: 'The request limit has been reached.',
 budget_exceeded: 'The client budget has been reached.',
 server_restart: 'The Hub restarted before the request completed.',
 stream_interrupted: 'The response stream ended before completion.',
 blocked: 'The request was blocked before it could complete.',
 interrupted: 'The request was interrupted.',
 cancelled: 'The request was cancelled.',
 error: 'The request could not be completed.'
}));
function describe(r) {
 if (!r || ['ok','cached','running'].includes(r.status)) return {error:null,error_code:null,safe_reason:null};
 const token = String(r.error_code || r.error || '').split(/[\s:|]/,1)[0];
 const code = reasons.has(token) ? token : reasons.has(r.status) ? r.status : 'error';
 return {error:code,error_code:code,safe_reason:reasons.get(code)};
}
function recentFailures(db, time = Date.now()) {
 const asOf = new Date(time).toISOString();
 const rows = db.prepare(`SELECT id,COALESCE(failed_at,created_at) AS at,status,error,error_code
    FROM requests WHERE status IN ('blocked','error','interrupted')
    AND client_id IS NOT NULL AND client_id NOT IN ('coding-tool-test','nika-playground')
    AND COALESCE(failed_at,created_at)>? AND COALESCE(failed_at,created_at)<=?
    ORDER BY at DESC,id`).all(new Date(time-300000).toISOString(),asOf)
    .map(r=>({...r,...describe(r)}));
 return {count:rows.length,windowMinutes:5,asOf,rows,
    latestAt:rows[0]?.at??null,latestError:rows[0]?.error??null};
}
module.exports={describe,recentFailures};
