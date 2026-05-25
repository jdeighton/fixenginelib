import { XMLParser } from 'fast-xml-parser';

export interface FieldDef {
  tag: number;
  name: string;
  type: string;
  enums: Map<string, string>;
}

export interface MessageDef {
  name: string;
  msgType: string;
  category: 'admin' | 'app';
  requiredTags: number[];
}

export interface ParsedDictionary {
  byTag: Map<number, FieldDef>;
  byName: Map<string, number>;
  messages: Map<string, MessageDef>;
}

interface XmlValue { '@_enum': string; '@_description': string }
interface XmlField { '@_number': string; '@_name': string; '@_type': string; value?: XmlValue | XmlValue[] }
interface XmlMsgField { '@_name': string; '@_required': string }
interface XmlMessage { '@_name': string; '@_msgtype': string; '@_msgcat': string; field?: XmlMsgField | XmlMsgField[] }

export function parseDictionaryXml(xml: string): ParsedDictionary {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', isArray: (name) => ['field', 'value', 'message', 'group'].includes(name) });
  const doc = parser.parse(xml);
  const root = doc.fix;

  const byTag = new Map<number, FieldDef>();
  const byName = new Map<string, number>();

  for (const f of (root.fields?.field ?? []) as XmlField[]) {
    const tag = Number(f['@_number']);
    const name = f['@_name'];
    const type = f['@_type'] ?? '';
    const enums = new Map<string, string>();

    const values = f.value ? (Array.isArray(f.value) ? f.value : [f.value]) : [];
    for (const v of values as XmlValue[]) {
      enums.set(String(v['@_enum']), v['@_description'] ?? '');
    }

    byTag.set(tag, { tag, name, type, enums });
    byName.set(name, tag);
  }

  const messages = new Map<string, MessageDef>();

  for (const m of (root.messages?.message ?? []) as XmlMessage[]) {
    const msgType = m['@_msgtype'];
    const category = m['@_msgcat'] === 'admin' ? 'admin' : 'app';
    const fields = m.field ? (Array.isArray(m.field) ? m.field : [m.field]) : [];
    const requiredTags: number[] = [];

    for (const mf of fields as XmlMsgField[]) {
      if (mf['@_required'] === 'Y') {
        const tag = byName.get(mf['@_name']);
        if (tag !== undefined) requiredTags.push(tag);
      }
    }

    messages.set(msgType, { name: m['@_name'], msgType, category, requiredTags });
  }

  return { byTag, byName, messages };
}
