import type { Folder } from '@notes/shared';

export interface FolderNode extends Folder {
  depth: number;
  hasChildren: boolean;
  path: string;
}

/** Folders in tree order (parents before their children) with depth and full path. */
export function flattenFolders(folders: Folder[]): FolderNode[] {
  const byParent = new Map<string | null, Folder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? [];
    list.push(f);
    byParent.set(f.parentId, list);
  }
  const ids = new Set(folders.map((f) => f.id));
  const out: FolderNode[] = [];
  const walk = (parent: string | null, depth: number, prefix: string) => {
    for (const f of byParent.get(parent) ?? []) {
      const path = prefix ? `${prefix} / ${f.name}` : f.name;
      out.push({ ...f, depth, hasChildren: (byParent.get(f.id) ?? []).length > 0, path });
      walk(f.id, depth + 1, path);
    }
  };
  walk(null, 0, '');
  // Folders whose parent is missing still show, at the top level.
  for (const f of folders) {
    if (f.parentId && !ids.has(f.parentId) && !out.some((o) => o.id === f.id)) {
      out.push({ ...f, depth: 0, hasChildren: false, path: f.name });
    }
  }
  return out;
}

export function folderPath(folders: Folder[], id: string | null | undefined): string | null {
  if (!id) return null;
  return flattenFolders(folders).find((f) => f.id === id)?.path ?? null;
}

/** Ids of a folder and everything inside it. */
export function withDescendants(folders: Folder[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}
