/**
 * WHICH AI SERVICE (Motion Studio, Stage 5) — the person's choice of service,
 * its address (for a custom one) and the model picked for each, remembered on
 * this device. The KEY is not: like a password it is kept only in memory,
 * for as long as the tab is open, and must be pasted again after a refresh.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { PROVIDERS, providerById, checkBaseUrl } from '../../shared/motionStudio/ai/providers.js';

const safeStorage = createJSONStorage(() => ({
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k) => { try { window.localStorage.removeItem(k); } catch { /* nothing to forget */ } }
}));

export const useAiSettingsStore = create(persist(
  (set) => ({
    providerId: 'openai',
    customBaseUrl: '',
    models: {},        // providerId → model name (remembered)
    keys: {},          // providerId → key (memory only, never saved)
    modelLists: {},    // providerId → names the key can use (this session)
    setProvider: (providerId) => set({ providerId: providerById(providerId) ? providerId : 'openai' }),
    setCustomBaseUrl: (customBaseUrl) => set({ customBaseUrl: String(customBaseUrl).slice(0, 300) }),
    setModel: (providerId, model) => set((s) => ({ models: { ...s.models, [providerId]: String(model).slice(0, 200) } })),
    setKey: (providerId, key) => set((s) => ({ keys: { ...s.keys, [providerId]: String(key) } })),
    setModelList: (providerId, list) => set((s) => ({ modelLists: { ...s.modelLists, [providerId]: list } })),
    forgetKey: (providerId) => set((s) => { const keys = { ...s.keys }; delete keys[providerId]; return { keys }; })
  }),
  {
    name: 'bhynd-motion-ai',
    version: 1,
    storage: safeStorage,
    // Never the key.
    partialize: (s) => ({ providerId: s.providerId, customBaseUrl: s.customBaseUrl, models: s.models })
  }
));

/** The full connection for the chosen service. */
export function aiConfig(state) {
  const provider = providerById(state.providerId) || PROVIDERS[0];
  return {
    providerId: provider.id,
    label: provider.custom ? 'The AI service' : provider.label.replace(/ \(.*\)$/, ''),
    protocol: provider.protocol,
    baseUrl: provider.custom ? state.customBaseUrl.trim() : provider.baseUrl,
    key: (state.keys[provider.id] || '').trim(),
    model: (state.models[provider.id] || '').trim(),
    local: !!provider.local || (provider.custom && checkBaseUrl(state.customBaseUrl).local),
    keyOptional: !!provider.keyOptional,
    provider
  };
}

/** What is missing before a request can be sent: { field: message } (empty when ready). */
export function aiConfigErrors(config, { needModel = true } = {}) {
  const errors = {};
  if (config.provider.custom) {
    const url = checkBaseUrl(config.baseUrl);
    if (!url.ok) errors.baseUrl = url.error;
  }
  if (!config.keyOptional && !config.key) errors.key = `Paste your ${config.label} key.`;
  else if (config.key && /\s/.test(config.key)) errors.key = 'The key has a space in it. Copy it again, without spaces.';
  if (needModel && !config.model) errors.model = 'Pick a model, or type its name.';
  return errors;
}
