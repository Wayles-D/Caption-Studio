/**
 * DESCRIBE IT's requests (V2.9.86): BHYND's own server asks the AI, so no key
 * is needed here (backend/services/describeService.js).
 */
import { create } from 'zustand';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

/** Whether it is set up and how many are left today. null: not known yet (or the server is still waking up). */
export const useDescribeStatus = create(() => ({ available: null, left: null }));

let asked = false;
/** Asks once a visit; asked again after a failure, when the box is next shown. */
export async function loadDescribeStatus() {
  if (asked) return;
  asked = true;
  try {
    const res = await fetch(`${API_BASE_URL}/api/ai/describe`);
    // A server from before this version has no such page.
    if (res.status === 404) { useDescribeStatus.setState({ available: false, left: 0 }); return; }
    if (!res.ok) throw new Error(String(res.status));
    const { available, left } = await res.json();
    useDescribeStatus.setState({ available: !!available, left: Number(left) || 0 });
  } catch { asked = false; }
}

/** The plan for a description. Throws an Error with words for the person (`aborted` when they stopped it). */
export async function requestPlan(body, signal) {
  let res;
  try {
    res = await fetch(`${API_BASE_URL}/api/ai/describe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw Object.assign(new Error('Stopped. Nothing was changed.'), { aborted: true });
    throw new Error('Could not reach BHYND. Check your internet connection and try again.');
  }
  const answer = await res.json().catch(() => ({}));
  if (Number.isFinite(answer.left)) useDescribeStatus.setState({ left: answer.left });
  if (!res.ok || !answer.plan) throw new Error(answer.message || 'Something went wrong. Try again in a moment.');
  return answer.plan;
}
