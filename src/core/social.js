'use strict';

class SocialClient {
  constructor(apiUrl = '') {
    this.apiUrl = (apiUrl || '').replace(/\/+$/, '');
    this.id = null;
    this.secret = null;
  }

  configure({ apiUrl, id, secret }) {
    if (apiUrl !== undefined) this.apiUrl = (apiUrl || '').replace(/\/+$/, '');
    if (id !== undefined) this.id = id || null;
    if (secret !== undefined) this.secret = secret || null;
  }

  get ready() {
    return Boolean(this.apiUrl && this.id && this.secret);
  }

  async req(method, pathname, body, { auth = true } = {}) {
    if (!this.apiUrl) throw new Error('Service ModBench non configuré');
    const headers = { 'User-Agent': 'ModBench/1.2.0', Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth) {
      if (!this.id || !this.secret) throw new Error('Profil ModBench non initialisé');
      headers.Authorization = `Bearer ${this.id}:${this.secret}`;
    }
    const res = await fetch(`${this.apiUrl}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Erreur serveur (${res.status})`);
    return data;
  }

  register(pseudo) {
    return this.req('POST', '/api/register', { pseudo }, { auth: false });
  }

  me() {
    return this.req('GET', '/api/me');
  }

  updateProfile(patch) {
    return this.req('PUT', '/api/me', patch);
  }

  friends() {
    return this.req('GET', '/api/friends');
  }

  requestFriend(friendCode) {
    return this.req('POST', '/api/friends/request', { friendCode });
  }

  respondFriend(friendId, accept) {
    return this.req('POST', '/api/friends/respond', { friendId, accept: !!accept });
  }

  removeFriend(friendId) {
    return this.req('DELETE', `/api/friends/${encodeURIComponent(friendId)}`);
  }

  presence(payload) {
    return this.req('POST', '/api/presence', payload);
  }

  invite(toId, payload) {
    return this.req('POST', '/api/invites', { toId, ...payload });
  }

  dismissInvite(id) {
    return this.req('DELETE', `/api/invites/${encodeURIComponent(id)}`);
  }
}

module.exports = { SocialClient };
