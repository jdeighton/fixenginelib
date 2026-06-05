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

export interface GroupDef {
  delimiterTag: number;
  memberTags: Set<number>;
}

export interface ParsedDictionary {
  byTag: Map<number, FieldDef>;
  byName: Map<string, number>;
  messages: Map<string, MessageDef>;
  groups: Map<number, GroupDef>;
  messageGroups: Map<string, Map<number, GroupDef>>;
}

interface XmlValue { '@_enum': string; '@_description': string }
interface XmlField { '@_number': string; '@_name': string; '@_type': string; value?: XmlValue | XmlValue[] }
interface XmlMsgField { '@_name': string; '@_required': string }
interface XmlMessage { '@_name': string; '@_msgtype': string; '@_msgcat': string; field?: XmlMsgField | XmlMsgField[]; component?: XmlMsgField | XmlMsgField[] }
interface XmlGroup { '@_name': string; field?: XmlMsgField | XmlMsgField[] }
interface XmlComponent { '@_name': string; group?: XmlGroup | XmlGroup[] }

export function parseDictionaryXml(xml: string): ParsedDictionary {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', isArray: (name) => ['field', 'value', 'message', 'group', 'component'].includes(name) });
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

  const parseGroup = (g: XmlGroup): [number, GroupDef] | undefined => {
    const noXTag = byName.get(g['@_name']);
    if (noXTag === undefined) return undefined;
    const memberFields: XmlMsgField[] = g.field ? (Array.isArray(g.field) ? g.field : [g.field]) : [];
    const memberTags = new Set(memberFields.map((f) => byName.get(f['@_name'])).filter((t): t is number => t !== undefined));
    const delimiterTag = memberFields.length > 0 ? byName.get(memberFields[0]['@_name']) : undefined;
    if (delimiterTag === undefined) return undefined;
    return [noXTag, { delimiterTag, memberTags }];
  };

  // Per-component group map (used to resolve message → component → groups)
  const compGroups = new Map<string, Map<number, GroupDef>>();
  for (const comp of (root.components?.component ?? []) as XmlComponent[]) {
    const xmlGroups: XmlGroup[] = comp.group ? (Array.isArray(comp.group) ? comp.group : [comp.group]) : [];
    if (xmlGroups.length === 0) continue;
    const compMap = new Map<number, GroupDef>();
    for (const g of xmlGroups) {
      const parsed = parseGroup(g);
      if (parsed) compMap.set(parsed[0], parsed[1]);
    }
    if (compMap.size > 0) compGroups.set(comp['@_name'], compMap);
  }

  // Flat fallback map: first definition wins, header groups first
  const groups = new Map<number, GroupDef>();
  if (root.header?.group) {
    const headerGroups: XmlGroup[] = Array.isArray(root.header.group) ? root.header.group : [root.header.group];
    for (const g of headerGroups) {
      const parsed = parseGroup(g);
      if (parsed && !groups.has(parsed[0])) groups.set(parsed[0], parsed[1]);
    }
  }
  for (const [, compMap] of compGroups) {
    for (const [noXTag, groupDef] of compMap) {
      if (!groups.has(noXTag)) groups.set(noXTag, groupDef);
    }
  }

  // Per-message group map: resolve component refs to their group defs
  const messageGroups = new Map<string, Map<number, GroupDef>>();
  for (const m of (root.messages?.message ?? []) as XmlMessage[]) {
    const msgType = m['@_msgtype'];
    const compRefs: XmlMsgField[] = m.component ? (Array.isArray(m.component) ? m.component : [m.component]) : [];
    if (compRefs.length === 0) continue;
    const msgMap = new Map<number, GroupDef>();
    for (const ref of compRefs) {
      const compMap = compGroups.get(ref['@_name']);
      if (compMap) {
        for (const [noXTag, groupDef] of compMap) {
          if (!msgMap.has(noXTag)) msgMap.set(noXTag, groupDef);
        }
      }
    }
    if (msgMap.size > 0) messageGroups.set(msgType, msgMap);
  }

  return { byTag, byName, messages, groups, messageGroups };
}
