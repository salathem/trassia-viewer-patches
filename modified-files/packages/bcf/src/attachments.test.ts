/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { validateXML } from 'xmllint-wasm';
import { readBCF } from './reader.js';
import { writeBCF } from './writer.js';

const topicGuid = '7f0f1c1e-8f1b-4a55-9d3b-2f1f0c7d5a10';
const xsd = (version: string, file: string) =>
  readFileSync(new URL(`./__fixtures__/schemas/v${version.replace('.', '_')}/${file}`, import.meta.url), 'utf8');

async function archive(version: '2.1' | '3.0'): Promise<ArrayBuffer> {
  const zip = new JSZip();
  const links = '<ReferenceLink>https://example.com/?a=1&amp;b=2</ReferenceLink>';
  zip.file('bcf.version', `<?xml version="1.0"?><Version VersionId="${version}"/>`);
  zip.file(`${topicGuid}/markup.bcf`, `<?xml version="1.0"?><Markup><Topic Guid="${topicGuid}" TopicType="Issue" TopicStatus="Open">`
    + (version === '3.0' ? `<ReferenceLinks>${links}</ReferenceLinks>` : links)
    + '<Title>Beilagen</Title><CreationDate>2026-12-25T03:00:00Z</CreationDate><CreationAuthor>a@example.com</CreationAuthor></Topic></Markup>');
  zip.file(`${topicGuid}/notiz.txt`, 'Notiz');
  zip.file(`${topicGuid}/sub/teil.ifc`, 'ISO-10303-21;');
  zip.file('documents/plan.pdf', new Uint8Array([0, 255, 128, 7]));
  zip.file('../boese.txt', 'x');
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('attachments and links survive reading and writing (Trassia)', () => {
  for (const version of ['2.1', '3.0'] as const) {
    it(`BCF ${version}`, async () => {
      const once = await readBCF(await archive(version));
      const out = await (await writeBCF(once)).arrayBuffer();
      const zip = await JSZip.loadAsync(out);
      expect(await zip.file(`${topicGuid}/notiz.txt`)?.async('string')).toBe('Notiz');
      expect(await zip.file(`${topicGuid}/sub/teil.ifc`)?.async('string')).toBe('ISO-10303-21;');
      expect([...(await zip.file('documents/plan.pdf')!.async('uint8array'))]).toEqual([0, 255, 128, 7]);
      expect(Object.keys(zip.files).filter((name) => /boese/.test(name) && name.includes('..'))).toEqual([]);

      const markup = await zip.file(`${topicGuid}/markup.bcf`)!.async('string');
      const result = await validateXML({
        xml: [{ fileName: 'subject.xml', contents: markup }], schema: [xsd(version, 'markup.xsd')],
        preload: version === '3.0' ? [{ fileName: 'shared-types.xsd', contents: xsd('3.0', 'shared-types.xsd') }] : [],
      });
      expect(result.errors.map((e) => e.message)).toEqual([]);

      const again = await readBCF(out);
      expect([...again.topics.values()][0].referenceLinks).toEqual(['https://example.com/?a=1&b=2']);
      expect([...again.topics.values()][0].attachments).toEqual([...once.topics.values()][0].attachments);
    });
  }
});
