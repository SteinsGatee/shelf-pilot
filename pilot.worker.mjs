import { runAgent } from './agent.mjs';
self.onmessage = async ({ data }) => {
  try {
    const { shop, question, settings, focus } = data;
    self.postMessage(await runAgent({ shop, question, settings, focus }));
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
