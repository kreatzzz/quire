// Sumatra-style favorites: named pages in files, kept in IndexedDB beside recents.
import { useEffect, useState } from "react";
import { tx, type FileRef } from "./recents";

export interface Favorite {
  id: string; // `${file}#${page}`: one favorite per page of a file
  file: string; // the recents key (name:size)
  name: string; // file name
  page: number;
  label: string; // page label
  title: string; // optional name; empty shows the page label
  createdAt: number;
  handle?: FileRef; // reopens the file even after it leaves recents
}

const STORE = "favorites";
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function onFavoritesChange(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export async function listFavorites(): Promise<Favorite[]> {
  try {
    const all = await tx<Favorite[]>("readonly", (s) => s.getAll(), STORE);
    return all.sort((a, b) => a.name.localeCompare(b.name) || a.page - b.page);
  } catch {
    return [];
  }
}

export async function putFavorite(f: Favorite) {
  try {
    await tx("readwrite", (s) => s.put(f), STORE);
  } catch {
    /* private windows may refuse IndexedDB */
  }
  changed();
}

export async function removeFavorite(id: string) {
  try {
    await tx("readwrite", (s) => s.delete(id), STORE);
  } catch {
    /* ignore */
  }
  changed();
}

export const favoriteTitle = (f: Favorite) => f.title || `Page ${f.label}`;

// Favorites grouped by file, with `first` (the current document) leading.
export function groupFavorites(list: Favorite[], first?: string | null): { file: string; name: string; items: Favorite[] }[] {
  const groups = new Map<string, { file: string; name: string; items: Favorite[] }>();
  for (const f of list) {
    const g = groups.get(f.file) ?? { file: f.file, name: f.name, items: [] };
    g.items.push(f);
    groups.set(f.file, g);
  }
  return [...groups.values()].sort((a, b) => Number(b.file === first) - Number(a.file === first));
}

// The favorites list, kept current across panels and the home screen.
export function useFavorites(): Favorite[] | null {
  const [list, setList] = useState<Favorite[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void listFavorites().then((l) => live && setList(l));
    load();
    const off = onFavoritesChange(load);
    return () => {
      live = false;
      off();
    };
  }, []);
  return list;
}
