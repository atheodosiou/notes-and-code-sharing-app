import { HttpError } from './errors.js';
import { ZipArchive } from 'archiver';
import { eq, isNull, and, asc } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { LIMITS, itemInputSchema, tagNameSchema, type Block, type ImportResult, type Item, type NotesExport } from '@notes/shared';
import type { DB } from '../db/client.js';
import { items } from '../db/schema.js';
import { badRequest } from './errors.js';
import { createFolder, folderRows } from './folders.js';
import { createItem, getItem } from './items.js';

/** Everything the user keeps. Trash, clips, share links and live sessions stay out. */
export function exportData(db: DB, userId: string, now = new Date()): NotesExport {
  const ids = db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.userId, userId), isNull(items.deletedAt)))
    .orderBy(asc(items.createdAt))
    .all();
  return {
    app: 'byteferry',
    version: 1,
    exportedAt: now.toISOString(),
    folders: folderRows(db, userId).map((f) => ({ id: f.id, name: f.name, parentId: f.parentId })),
    items: ids.map(({ id }) => {
      const { type, title, body, blocks, tags, folderId, pinned, createdAt, updatedAt } = getItem(db, userId, id);
      return { type, title, body, blocks, tags, folderId, pinned, createdAt, updatedAt };
    }),
  };
}

/* ---------------- Markdown ---------------- */

const BLOCK_MARK = '<!-- notes:block ';
const FENCE_NAMES: Record<string, string> = { Shell: 'bash', 'Plain text': 'text' };

/** A fence longer than any run of backticks inside the code. */
const fenceFor = (code: string) => '`'.repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map((m) => m.length + 1)));

export function toMarkdown(item: NotesExport['items'][number]): string {
  const head = [
    '---',
    `title: ${JSON.stringify(item.title)}`,
    `type: ${item.type}`,
    `tags: ${JSON.stringify(item.tags)}`,
    `pinned: ${item.pinned}`,
    `created: ${item.createdAt}`,
    `updated: ${item.updatedAt}`,
    '---',
    '',
  ].join('\n');
  const blocks = item.blocks.map((b) => {
    const fence = fenceFor(b.code);
    const info = FENCE_NAMES[b.language] ?? b.language.toLowerCase().replace(/\s+/g, '-');
    return `${BLOCK_MARK}${JSON.stringify({ language: b.language, filename: b.filename })} -->\n${fence}${info}\n${b.code}\n${fence}`;
  });
  return `${head}\n${[item.body, ...blocks].filter(Boolean).join('\n\n')}\n`;
}

/** A title as a file name that Windows, macOS and Linux all accept. */
function safeName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '').replace(/^\.+/, '');
  if (!name) return 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `${name}_` : name;
}

/** One .md file per item, in directories that mirror the folders. */
export function exportFiles(data: NotesExport): { path: string; content: string }[] {
  const byId = new Map(data.folders.map((f) => [f.id, f]));
  const dirOf = (id: string | null): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    for (let f = id ? byId.get(id) : undefined; f && !seen.has(f.id); f = f.parentId ? byId.get(f.parentId) : undefined) {
      seen.add(f.id);
      parts.unshift(safeName(f.name));
    }
    return parts.map((p) => `${p}/`).join('');
  };
  const taken = new Set<string>();
  return data.items.map((item) => {
    const base = dirOf(item.folderId) + safeName(item.title);
    let path = `${base}.md`;
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${base} (${n}).md`;
    taken.add(path.toLowerCase());
    return { path, content: toMarkdown(item) };
  });
}

export function exportZip(data: NotesExport): ZipArchive {
  const zip = new ZipArchive({ zlib: { level: 9 } });
  for (const f of exportFiles(data)) zip.append(f.content, { name: f.path });
  void zip.finalize();
  return zip;
}

/* ---------------- import ---------------- */

export const importSchema = z.object({
  files: z.array(z.object({ name: z.string().max(300), content: z.string() })).min(1).max(1000),
});

const exportSchema = z.object({
  app: z.enum(['byteferry', 'notes']),
  version: z.literal(1),
  folders: z.array(z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable() })).max(2000),
  items: z.array(z.record(z.unknown())).max(20_000),
});

const dateOf = (v: unknown) => {
  const d = typeof v === 'string' ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** Keeps the dates the item had before. */
function keepDates(db: DB, item: Item, created: unknown, updated: unknown) {
  const createdAt = dateOf(created);
  const updatedAt = dateOf(updated) ?? createdAt;
  if (!createdAt && !updatedAt) return;
  db.update(items)
    .set({ ...(createdAt ? { createdAt } : {}), ...(updatedAt ? { updatedAt } : {}) })
    .where(eq(items.id, item.id))
    .run();
}

/** Reads a .md file: ours with its code blocks, or any other as a note. */
export function fromMarkdown(fileName: string, text: string) {
  let source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const meta: Record<string, unknown> = {};
  const head = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  if (head) {
    for (const line of head[1]!.split('\n')) {
      const m = /^([\w-]+):\s*(.*)$/.exec(line);
      if (!m) continue;
      try {
        meta[m[1]!] = JSON.parse(m[2]!);
      } catch {
        meta[m[1]!] = m[2];
      }
    }
    source = source.slice(head[0].length);
  }

  const blocks: Block[] = [];
  const first = source.indexOf(BLOCK_MARK);
  let body = first < 0 ? source : source.slice(0, first);
  if (first >= 0) {
    const pattern = /<!-- notes:block (\{.*?\}) -->\n(`{3,})[^\n]*\n([\s\S]*?)\n\2(?=\n|$)/g;
    let end = first;
    for (const m of source.slice(first).matchAll(pattern)) {
      const info = JSON.parse(m[1]!) as { language?: string; filename?: string };
      blocks.push({ id: nanoid(8), language: info.language ?? 'Plain text', filename: info.filename ?? '', code: m[3]! });
      end = first + m.index + m[0].length;
    }
    // Anything written after the last block is kept as text.
    body = [body.trim(), source.slice(end).trim()].filter(Boolean).join('\n\n');
  }

  const rawTags = Array.isArray(meta.tags) ? meta.tags : typeof meta.tags === 'string' ? meta.tags.replace(/^\[|\]$/g, '').split(',') : [];
  const tags = rawTags.flatMap((t) => {
    const parsed = tagNameSchema.safeParse(String(t).replace(/["']/g, ''));
    return parsed.success ? [parsed.data] : [];
  });
  const title = typeof meta.title === 'string' ? meta.title : fileName.replace(/^.*[/\\]/, '').replace(/\.(md|markdown|txt)$/i, '');
  return {
    input: {
      type: meta.type === 'snippet' ? ('snippet' as const) : ('note' as const),
      title: title.slice(0, LIMITS.title),
      body: body.trim(),
      blocks,
      tags: tags.slice(0, LIMITS.tags),
      pinned: meta.pinned === true,
    },
    created: meta.created,
    updated: meta.updated,
  };
}

/** Only ever adds. What cannot be read is listed, and the rest still comes in. */
export function importFiles(db: DB, userId: string, input: unknown, device: string | null): ImportResult {
  const { files } = importSchema.parse(input);
  const result: ImportResult = { items: 0, folders: 0, skipped: [] };

  const add = (label: string, data: unknown, created: unknown, updated: unknown) => {
    const parsed = itemInputSchema.safeParse(data);
    if (!parsed.success) {
      result.skipped.push(`${label}: ${parsed.error.issues[0]?.message ?? 'not valid'}`);
      return;
    }
    try {
      keepDates(db, createItem(db, userId, parsed.data, device), created, updated);
      result.items++;
    } catch (err) {
      if (!(err instanceof HttpError) || err.code !== 'storage_full') throw err;
      result.skipped.push(`${label}: your storage is full`);
    }
  };

  for (const file of files) {
    if (/\.(md|markdown|txt)$/i.test(file.name)) {
      const md = fromMarkdown(file.name, file.content);
      add(file.name, md.input, md.created, md.updated);
      continue;
    }
    if (!/\.json$/i.test(file.name)) {
      result.skipped.push(`${file.name}: only .json and .md files can be imported`);
      continue;
    }
    let data: z.infer<typeof exportSchema>;
    try {
      data = exportSchema.parse(JSON.parse(file.content));
    } catch {
      result.skipped.push(`${file.name}: not a Byteferry export`);
      continue;
    }

    // Folders with the same name in the same place are reused, so importing twice makes no second tree.
    const mine = new Map<string, string | null>();
    const byId = new Map(data.folders.map((f) => [f.id, f]));
    const folderFor = (oldId: string | null, seen = new Set<string>()): string | null => {
      if (!oldId) return null;
      const known = mine.get(oldId);
      if (known !== undefined) return known;
      const folder = byId.get(oldId);
      if (!folder || seen.has(oldId)) return null;
      seen.add(oldId);
      const parentId = folderFor(folder.parentId, seen);
      const name = folder.name.trim().slice(0, LIMITS.folderName) || 'Folder';
      let id = folderRows(db, userId).find((r) => r.parentId === parentId && r.name === name)?.id;
      if (!id) {
        id = createFolder(db, userId, { name, parentId }).id;
        result.folders++;
      }
      mine.set(oldId, id);
      return id;
    };
    for (const f of data.folders) folderFor(f.id);

    data.items.forEach((item, i) => {
      const label = typeof item.title === 'string' && item.title ? item.title : `${file.name} item ${i + 1}`;
      add(label, { ...item, folderId: folderFor(typeof item.folderId === 'string' ? item.folderId : null) }, item.createdAt, item.updatedAt);
    });
  }

  if (!result.items && !result.folders && result.skipped.length) throw badRequest(result.skipped[0]!);
  return result;
}
