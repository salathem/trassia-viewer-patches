/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Trassia: files of a BCF archive the topic model only names (attached
 * documents, the BIM snippet file, bitmap images, `documents.xml`,
 * `extensions.xml`).
 *
 * The reader used to skip them, so opening a file and saving it again dropped
 * every attachment while the markup still pointed at it. They are carried as
 * they are and written back under the same name.
 */

import type JSZip from 'jszip';
import type { BCFAttachment } from './types.js';
import type { BcfArchive } from './writer-archive.js';
import { readEntryCapped, type ExpansionBudget } from './reader-limits.js';
import { unescapeXml } from './xml-text.js';

/** A plain relative path: no `..`, no root, no drive, no empty part. */
function isPlainPath(path: string): boolean {
  return path.length > 0 && !/[\\:\u0000-\u001f]/.test(path)
    && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** Files directly owned by `folder`, not by a topic folder nested in it. */
function ownEntries(zip: JSZip, folder: string, topicFolders: Iterable<string>): { path: string; entry: JSZip.JSZipObject }[] {
  const nested = [...topicFolders].map((f) => `${f}/`).filter((f) => f !== folder && f.startsWith(folder));
  return Object.values(zip.files)
    .filter((entry) => !entry.dir && entry.name.startsWith(folder) && !nested.some((f) => entry.name.startsWith(f)))
    .map((entry) => ({ path: entry.name.slice(folder.length), entry }))
    .filter(({ path }) => isPlainPath(path) && !/(?:^|\/)(?:__MACOSX\/|\.DS_Store$)/i.test(path));
}

async function load(entries: { path: string; entry: JSZip.JSZipObject }[], budget: ExpansionBudget): Promise<BCFAttachment[] | undefined> {
  const out: BCFAttachment[] = [];
  for (const { path, entry } of entries) out.push({ path, base64: toBase64(await readEntryCapped(entry, 'uint8array', budget)) });
  return out.length > 0 ? out : undefined;
}

/** Attachments inside one topic folder. Views and their snapshots are read elsewhere. */
export function readTopicAttachments(
  zip: JSZip, topicFolder: string, topicFolders: Iterable<string>, markup: string, budget: ExpansionBudget,
): Promise<BCFAttachment[] | undefined> {
  const entries = ownEntries(zip, `${topicFolder}/`, topicFolders);
  const views = new Set(entries.filter(({ path }) => /\.bcfv$/i.test(path)).map(({ path }) => path.replace(/\.bcfv$/i, '').toLowerCase()));
  const snapshots = new Set([...markup.matchAll(/<Snapshot>([^<]+)<\/Snapshot>/g)].map((m) => unescapeXml(m[1])));
  return load(entries.filter(({ path }) => !/^markup\.bcf$|\.bcfv$/i.test(path) && !snapshots.has(path)
    && !/^(?:snapshot|snapshot_[^/]*|[^/]*_snapshot)\.(?:png|jpe?g)$/i.test(path)
    && !(/\.(?:png|jpe?g)$/i.test(path) && views.has(path.replace(/\.[^.]*$/, '').toLowerCase()))), budget);
}

/** Attachments outside every topic folder, e.g. BCF 3.0 `documents/`. */
export function readProjectAttachments(
  zip: JSZip, root: string, topicFolders: Iterable<string>, budget: ExpansionBudget,
): Promise<BCFAttachment[] | undefined> {
  return load(ownEntries(zip, root, topicFolders)
    .filter(({ path }) => !/^(?:bcf\.version|project\.bcfp)$|(?:^|\/)markup\.bcf$/i.test(path)), budget);
}

/** Write attachments back. A file the writer made itself always wins. */
export function writeAttachments(zip: BcfArchive, folder: string, attachments: readonly BCFAttachment[] | undefined): void {
  for (const { path, base64 } of attachments ?? []) {
    if (isPlainPath(path) && !zip.has(folder + path)) zip.file(folder + path, fromBase64(base64));
  }
}

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  // Multiples of three, so only the last part can need padding.
  for (let i = 0; i < bytes.length; i += 12_288) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 12_288))));
  return parts.join('');
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
