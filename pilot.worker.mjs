import { runAgent } from './agent.mjs';
import { speak } from './lang.mjs';

self.onmessage = async ({ data }) => {
  try {
    const { shop, question, settings, focus, lang } = data;
    speak(lang);
    self.postMessage(await runAgent({ shop, question, settings, focus }));
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
