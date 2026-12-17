import { describe, expect, it } from 'vitest';
import { clearDraft, draftPath, listDrafts, loadDraft, saveDraft, type Store } from './drafts';

function memory(): Store {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

describe('brouillons de séance', () => {
  it('chemins', () => {
    expect(draftPath('creer')).toBe('/creer');
    expect(draftPath('creer', 'a')).toBe('/creer/a');
    expect(draftPath('editer')).toBe('/editer/nouvelle');
    expect(draftPath('editer', 'b')).toBe('/editer/b');
  });

  it('enregistrer, relire, lister, effacer', () => {
    const s = memory();
    saveDraft('/creer', 'Jambes', { items: [1] }, s, 1000);
    saveDraft('/editer/b', 'Haut du corps', { x: 1 }, s, 2000);
    expect(loadDraft<{ items: number[] }>('/creer', s)?.data.items).toEqual([1]);
    expect(listDrafts(s, 3000).map((d) => d.name)).toEqual(['Haut du corps', 'Jambes']);
    clearDraft('/creer', s);
    expect(loadDraft('/creer', s)).toBeNull();
  });

  it('reprend l’ancien brouillon du créateur et oublie les vieux brouillons', () => {
    const s = memory();
    s.setItem('chrono.createur.brouillon', JSON.stringify({ name: 'Ancien', prep: null, items: [{ id: 'x' }] }));
    expect(loadDraft<{ name: string }>('/creer', s)?.data.name).toBe('Ancien');
    expect(s.getItem('chrono.createur.brouillon')).toBeNull();
    saveDraft('/editer/v', 'Vieux', {}, s, 0);
    expect(listDrafts(s, 40 * 24 * 3600_000).map((d) => d.name)).toEqual(['Ancien']);
  });
});
