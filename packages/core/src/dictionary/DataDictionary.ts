import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { parseDictionaryXml } from './parseXml.js';
import type { ParsedDictionary, GroupDef } from './parseXml.js';

export type { GroupDef };

const __dirname = dirname(fileURLToPath(import.meta.url));

export class DataDictionary {
  private readonly _data: ParsedDictionary;

  private constructor(data: ParsedDictionary) {
    this._data = data;
  }

  getFieldName(tag: number): string | undefined {
    return this._data.byTag.get(tag)?.name;
  }

  getFieldType(tag: number): string | undefined {
    return this._data.byTag.get(tag)?.type;
  }

  getEnumDescription(tag: number, value: string): string | undefined {
    return this._data.byTag.get(tag)?.enums.get(value);
  }

  getMessageName(msgType: string): string | undefined {
    return this._data.messages.get(msgType)?.name;
  }

  getRequiredFields(msgType: string): number[] {
    return this._data.messages.get(msgType)?.requiredTags ?? [];
  }

  getGroupDef(noXTag: number, msgType?: string): GroupDef | undefined {
    if (msgType !== undefined) {
      const specific = this._data.messageGroups.get(msgType)?.get(noXTag);
      if (specific !== undefined) return specific;
    }
    return this._data.groups.get(noXTag);
  }

  /** Returns the valid enum values for a field, or undefined if the field has no restricted value set. */
  getEnumValues(tag: number): string[] | undefined {
    const field = this._data.byTag.get(tag);
    if (!field || field.enums.size === 0) return undefined;
    return [...field.enums.keys()];
  }

  static forVersion(version: 'FIX.4.2' | 'FIX.4.4'): DataDictionary {
    const filename = version === 'FIX.4.2' ? 'FIX42.xml' : 'FIX44.xml';
    const xml = readFileSync(join(__dirname, 'specs', filename), 'utf8');
    return new DataDictionary(parseDictionaryXml(xml));
  }

  static async fromFile(path: string): Promise<DataDictionary> {
    const xml = await readFile(path, 'utf8');
    return new DataDictionary(parseDictionaryXml(xml));
  }
}
