// Reminders are switched off for now. Restore the old notify.js to bring them back.
const Notify = {
  db: null,
  bell: () => '',
  mount(){}, paint(){},
  init(client){ this.db = client; this.dropDevice().catch(() => {}); },
  async dropDevice(){
    if (!this.db || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
    if (!sub) return;
    await this.db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
};
