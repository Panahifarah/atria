// Saves only while it is being removed, after the uninstall has begun.
let api;

export default {
  async activate(atria) {
    api = atria;
    const starts = ((await atria.storage.get('starts')) ?? 0) + 1;
    await atria.storage.set('starts', starts);
    const note = await atria.storage.get('note');
    atria.ui.registerWidget().textContent = note ? `Saved ${note}` : `Fresh ${starts}`;
  },
  async deactivate() {
    await new Promise((done) => setTimeout(done, 100));
    await api?.storage.set('note', 'resurrected');
  },
};
